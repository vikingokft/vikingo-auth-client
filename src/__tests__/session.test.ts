import { describe, it, expect, beforeAll } from 'vitest'
import { generateKeyPair, jwtVerify, SignJWT, type CryptoKey } from 'jose'
import { resolveConfig, type ResolvedConfig } from '../core/config'
import { packSession, unpackSession } from '../core/session'
import type { Session } from '../core/types'

// A szerver RS256 kulcspárját egy helyi pár helyettesíti; a JWKS-lekérés helyett a teszt-ellenőrző
// ugyanazt a jwtVerify-t futtatja, mint a valódi verifyAuthJwt (issuer + audience nélkül).
let serverKey: CryptoKey
let serverPublic: CryptoKey
let attackerKey: CryptoKey

beforeAll(async () => {
  const pair = await generateKeyPair('RS256')
  serverKey = pair.privateKey
  serverPublic = pair.publicKey
  attackerKey = (await generateKeyPair('RS256')).privateKey
})

const now = () => Math.floor(Date.now() / 1000)

async function serverToken(key: CryptoKey, claims: Record<string, unknown> = {}, ttl = 3600): Promise<string> {
  return new SignJWT({ email: 'user@wpviking.com', name: 'Test User', hd: 'wpviking.com', ...claims })
    .setProtectedHeader({ alg: 'RS256' })
    .setSubject('12345')
    .setIssuedAt()
    .setExpirationTime(now() + ttl)
    .sign(key)
}

async function verifyToken(token: string, _config: ResolvedConfig): Promise<Session> {
  const { payload } = await jwtVerify(token, serverPublic)
  return {
    sub: payload.sub as string,
    email: payload.email as string,
    name: payload.name as string,
    hd: payload.hd as string,
    iat: payload.iat ?? 0,
    exp: payload.exp ?? 0,
  }
}

async function session(token: string, extra: Partial<Session> = {}): Promise<Session> {
  return { ...(await verifyToken(token, resolveConfig({ appId: 'app1' }))), token, lastSyncedAt: Date.now(), ...extra }
}

describe('session pack/unpack', () => {
  it('round-trips a session (public client, no secret)', async () => {
    const config = resolveConfig({ appId: 'app1' })
    const token = await serverToken(serverKey)
    const cookie = await packSession(await session(token), config)
    const unpacked = await unpackSession(cookie, config, verifyToken)
    expect(unpacked?.email).toBe('user@wpviking.com')
    expect(unpacked?.token).toBe(token)
    expect(unpacked?.lastSyncedAt).toBeTypeOf('number')
  })

  it('round-trips with an explicit sessionSecret and with a clientSecret', async () => {
    const token = await serverToken(serverKey)
    for (const config of [
      resolveConfig({ appId: 'app1', sessionSecret: 'a'.repeat(64) }),
      resolveConfig({ appId: 'app1', clientSecret: 'shared-secret-value' }),
    ]) {
      const cookie = await packSession(await session(token), config)
      expect((await unpackSession(cookie, config, verifyToken))?.email).toBe('user@wpviking.com')
    }
  })

  it('reads VIKINGO_AUTH_SESSION_SECRET from the environment', () => {
    process.env.VIKINGO_AUTH_SESSION_SECRET = 'env-secret'
    try {
      expect(resolveConfig({ appId: 'app1' }).sessionSecret).toBe('env-secret')
    } finally {
      delete process.env.VIKINGO_AUTH_SESSION_SECRET
    }
  })

  it('rejects a cookie forged with the public appId key and a self-made token', async () => {
    // A 0.12.x-es támadás: a süti kulcsa az appId-ből jön, ezt bárki ki tudja számolni.
    const config = resolveConfig({ appId: 'app1' })
    const forgedToken = await serverToken(attackerKey, { email: 'tamado@pelda.hu' })
    const cookie = await packSession(await session(await serverToken(serverKey), { token: forgedToken }), config)
    expect(await unpackSession(cookie, config, verifyToken)).toBeNull()
  })

  it('rejects an old-format cookie that carries claims but no token', async () => {
    const config = resolveConfig({ appId: 'app1' })
    const key = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('x')))
    const legacy = await new SignJWT({ sub: '1', email: 'tamado@pelda.hu', name: 'x', hd: 'vikingo.hu' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime(now() + 3600)
      .sign(key)
    expect(await unpackSession(legacy, resolveConfig({ appId: 'app1', sessionSecret: 'x' }), verifyToken)).toBeNull()
    expect(await unpackSession(legacy, config, verifyToken)).toBeNull()
  })

  it('drops a lastSyncedAt in the future, so /sync cannot be skipped', async () => {
    const config = resolveConfig({ appId: 'app1' })
    const token = await serverToken(serverKey)
    const cookie = await packSession(await session(token, { lastSyncedAt: Date.now() + 365 * 864e5 }), config)
    const unpacked = await unpackSession(cookie, config, verifyToken)
    expect(unpacked).not.toBeNull()
    expect(unpacked?.lastSyncedAt).toBeUndefined()
  })

  it('refuses to pack a session without a token', async () => {
    const config = resolveConfig({ appId: 'app1' })
    const { token: _t, ...noToken } = await session(await serverToken(serverKey))
    await expect(packSession(noToken, config)).rejects.toThrow('session_token_missing')
  })

  it('rejects a tampered cookie and a cookie of another app', async () => {
    const token = await serverToken(serverKey)
    const config1 = resolveConfig({ appId: 'app1' })
    const cookie = await packSession(await session(token), config1)
    expect(await unpackSession(cookie.slice(0, -2) + 'XX', config1, verifyToken)).toBeNull()
    expect(await unpackSession(cookie, resolveConfig({ appId: 'app2' }), verifyToken)).toBeNull()
  })

  it('rejects an expired server token', async () => {
    const config = resolveConfig({ appId: 'app1' })
    const expired = await serverToken(serverKey, {}, -60)
    const s = { ...(await session(await serverToken(serverKey))), token: expired }
    const cookie = await packSession(s, config)
    expect(await unpackSession(cookie, config, verifyToken)).toBeNull()
  })

  it('rejects malformed cookie', async () => {
    expect(await unpackSession('not-a-jwt', resolveConfig({ appId: 'app1' }), verifyToken)).toBeNull()
  })
})

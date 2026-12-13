import { jwtVerify, SignJWT } from 'jose'
import type { ResolvedConfig } from './config'
import type { Session } from './types'
import { verifyAuthJwt } from './verify'

// HKDF info string — verziózott, hogy a jövőben rotálható legyen a session key derivation
// anélkül hogy a régi verzióval aláírt érvényes cookie-k tönkremennének (v2 esetén fallback logika kellene).
const SESSION_KEY_INFO = 'vikingo-auth-session-v2'

async function deriveFromSecret(secret: string): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  const masterKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    'HKDF',
    false,
    ['deriveBits'],
  )
  // Üres salt szándékos: per-app determinisztikus kulcsot akarunk, hogy ugyanaz az input
  // (clientSecret VAGY appId) mindig ugyanazt a session-aláíró kulcsot adja. Különböző app-ok
  // eltérő kulcsot kapnak, mert az input is eltér.
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(0),
      info: encoder.encode(SESSION_KEY_INFO),
    },
    masterKey,
    256,
  )
  return new Uint8Array(bits)
}

async function sessionKey(config: ResolvedConfig): Promise<Uint8Array> {
  if (config.sessionSecret) {
    const hashed = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(config.sessionSecret))
    return new Uint8Array(hashed)
  }
  // Titok nélkül a kulcs az appId-ből jön, ami nyilvános (látszik az /authorize linkben), tehát
  // ez a HMAC önmagában bárki által hamisítható. Ezért a süti a szerver RS256-tal aláírt tokenjét
  // hordozza, és az unpackSession azt minden kérésnél a JWKS-sel ellenőrzi: ez a valódi védelem.
  const basis = config.clientSecret ?? `vikingo-auth:${config.appId}`
  return await deriveFromSecret(basis)
}

type VerifyToken = (token: string, config: ResolvedConfig) => Promise<Session>

/** A süti tartalma: a szerver tokenje (`t`) és az utolsó /sync ideje (`s`, ms). */
export async function packSession(session: Session, config: ResolvedConfig): Promise<string> {
  if (!session.token) throw new Error('session_token_missing')
  const key = await sessionKey(config)
  return new SignJWT({ t: session.token, s: session.lastSyncedAt ?? 0 })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(session.exp)
    .sign(key)
}

export async function unpackSession(
  cookie: string,
  config: ResolvedConfig,
  verifyToken: VerifyToken = verifyAuthJwt,
): Promise<Session | null> {
  try {
    const key = await sessionKey(config)
    const { payload } = await jwtVerify(cookie, key)
    if (typeof payload.t !== 'string') return null
    const claims = await verifyToken(payload.t, config)
    // Jövőbeli időpont nem lehet: különben a /sync (letiltott user kirúgása) sosem futna le.
    const synced = typeof payload.s === 'number' && payload.s > 0 && payload.s <= Date.now() ? payload.s : undefined
    return { ...claims, token: payload.t, lastSyncedAt: synced }
  } catch {
    return null
  }
}

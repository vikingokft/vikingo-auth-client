import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  ANONYMOUS,
  devViewer,
  EMPTY_FRAME,
  fetchFrame,
  fetchOffer,
  gate,
  loginUrl,
  resolveKincstarConfig,
  RETURN_PLACEHOLDER,
  verifyViewerToken,
} from '../kincstar/core'

const config = { url: 'https://kincstar.vikingo.hu', app: 'mellekletek' }

let keys: JWTVerifyGetKey
let sign: (claims: Record<string, unknown>, overrides?: { iss?: string; aud?: string; ttl?: number }) => Promise<string>
let forge: typeof sign

async function signer() {
  const pair = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'kincstar-1', alg: 'RS256' }
  const make: typeof sign = (claims, overrides = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'kincstar-1' })
      .setIssuer(overrides.iss ?? config.url)
      .setAudience(overrides.aud ?? config.app)
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + (overrides.ttl ?? 60))
      .sign(pair.privateKey)
  return { make, jwks: createLocalJWKSet({ keys: [jwk] }) }
}

beforeAll(async () => {
  const real = await signer()
  keys = real.jwks
  sign = real.make
  forge = (await signer()).make
})

const anna = { state: 'aktiv', sub: '101', email: 'anna@pelda.hu', name: 'Kovács Anna' }

describe('a Kincstár igazolásának ellenőrzése', () => {
  it('érvényes igazolásból megadja a látogatót', async () => {
    expect(await verifyViewerToken(await sign(anna), config, keys)).toEqual(anna)
  })

  it('a Fegyvertár-fiók nélküli, külső látogatót is felismeri', async () => {
    const viewer = await verifyViewerToken(await sign({ ...anna, state: 'kulso', sub: 'vendeg:12' }), config, keys)
    expect(viewer).toMatchObject({ state: 'kulso', sub: 'vendeg:12' })
  })

  it('a név hiánya nem hiba', async () => {
    const viewer = await verifyViewerToken(await sign({ state: 'munkatars', sub: 'munkatars:b@vikingo.hu', email: 'b@vikingo.hu' }), config, keys)
    expect(viewer).toMatchObject({ state: 'munkatars', name: '' })
  })

  it('másik mini appnak szóló igazolást nem fogad el', async () => {
    await expect(verifyViewerToken(await sign(anna, { aud: 'oklevelek' }), config, keys)).rejects.toThrow()
  })

  it('más kibocsátótól nem fogad el igazolást', async () => {
    await expect(verifyViewerToken(await sign(anna, { iss: 'https://evil.example' }), config, keys)).rejects.toThrow()
  })

  it('lejárt igazolást nem fogad el', async () => {
    await expect(verifyViewerToken(await sign(anna, { ttl: -120 }), config, keys)).rejects.toThrow()
  })

  it('idegen kulccsal aláírt igazolást nem fogad el', async () => {
    await expect(verifyViewerToken(await forge(anna), config, keys)).rejects.toThrow()
  })

  it('külső oldalra szóló átlépési igazolást nem fogad el', async () => {
    await expect(verifyViewerToken(await sign({ ...anna, use: 'atlepes' }), config, keys)).rejects.toThrow('invalid_token_use')
  })

  it('ismeretlen állapotot és hiányzó adatot nem fogad el', async () => {
    await expect(verifyViewerToken(await sign({ ...anna, state: 'admin' }), config, keys)).rejects.toThrow('invalid_token_claims')
    await expect(verifyViewerToken(await sign({ state: 'aktiv', sub: '101' }), config, keys)).rejects.toThrow('invalid_token_claims')
    await expect(verifyViewerToken('nem.egy.token', config, keys)).rejects.toThrow()
  })
})

describe('beállítás', () => {
  it('a környezeti változókból dolgozik, a cím végéről leveszi a perjelet', () => {
    expect(resolveKincstarConfig({}, { KINCSTAR_APP: 'minta', KINCSTAR_URL: 'http://localhost:3000/' })).toEqual({
      url: 'http://localhost:3000',
      app: 'minta',
    })
    expect(resolveKincstarConfig({ app: 'minta' }, {}).url).toBe('https://kincstar.vikingo.hu')
  })

  it('azonosító nélkül érthető hibát ad', () => {
    expect(() => resolveKincstarConfig({}, {})).toThrow('kincstar_app_missing')
    expect(() => resolveKincstarConfig({ app: 'Rossz Név' }, {})).toThrow('kincstar_app_missing')
  })
})

describe('próbalátogató helyi fejlesztéshez', () => {
  it('a választott állapotot adja', () => {
    expect(devViewer({ KINCSTAR_DEV_VIEWER: 'aktiv' })).toMatchObject({ state: 'aktiv' })
    expect(devViewer({ KINCSTAR_DEV_VIEWER: 'kulso' })).toMatchObject({ state: 'kulso' })
    expect(devViewer({ KINCSTAR_DEV_VIEWER: 'munkatars' })).toMatchObject({ state: 'munkatars', sub: 'munkatars:proba@vikingo.hu' })
    expect(devViewer({ KINCSTAR_DEV_VIEWER: 'nevtelen' })).toEqual(ANONYMOUS)
  })

  it('élesben soha nem kapcsol be', () => {
    expect(devViewer({ KINCSTAR_DEV_VIEWER: 'aktiv', NODE_ENV: 'production' })).toBeNull()
    expect(devViewer({ KINCSTAR_DEV_VIEWER: 'munkatars', VERCEL_ENV: 'production' })).toBeNull()
  })

  it('ismeretlen értékre és beállítás nélkül nincs próbalátogató', () => {
    expect(devViewer({ KINCSTAR_DEV_VIEWER: 'admin' })).toBeNull()
    expect(devViewer({})).toBeNull()
  })
})

describe('zárt művelet', () => {
  it('aktív tagot és munkatársat továbbenged', () => {
    expect(gate({ ...anna, state: 'aktiv' }).ok).toBe(true)
    expect(gate({ ...anna, state: 'munkatars' }).ok).toBe(true)
  })

  it('névtelennél belépést, élő tagság nélkül tagságot kér', () => {
    expect(gate(ANONYMOUS)).toMatchObject({ ok: false, reason: 'belepes' })
    expect(gate({ ...anna, state: 'nem_aktiv' })).toMatchObject({ ok: false, reason: 'tagsag' })
    expect(gate({ ...anna, state: 'kulso' })).toMatchObject({ ok: false, reason: 'tagsag' })
  })
})

describe('belépés címe', () => {
  it('a Kincstár belépőoldalára visz, a megadott útvonalra tér vissza', () => {
    expect(loginUrl('/mellekletek/logo?x=1', {}, {})).toBe('https://kincstar.vikingo.hu/belepes?vissza=%2Fmellekletek%2Flogo%3Fx%3D1')
  })

  it('idegen címre nem enged visszatérni', () => {
    expect(loginUrl('https://evil.example', {}, {})).toBe('https://kincstar.vikingo.hu/belepes?vissza=%2F')
    expect(loginUrl('//evil.example', {}, {})).toBe('https://kincstar.vikingo.hu/belepes?vissza=%2F')
  })
})

const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })

describe('ajánlat és keret a Kincstárból', () => {
  const offer = { title: 'Visszavár a Fegyvertár', text: 'Újítsd meg.', button: 'Tagság megújítása', url: 'https://pelda.hu/x' }

  it('az ajánlatot a látogató állapotával kéri le', async () => {
    let asked = ''
    const got = await fetchOffer('nem_aktiv', config, async (url) => {
      asked = url
      return new Response(JSON.stringify(offer))
    })
    expect(got).toEqual(offer)
    expect(asked).toBe('https://kincstar.vikingo.hu/api/ajanlat?app=mellekletek&allapot=nem_aktiv')
  })

  it('hibás vagy hiányos ajánlatra, nem https linkre és hibára null', async () => {
    expect(await fetchOffer('nevtelen', config, reply({ title: 'x' }))).toBeNull()
    expect(await fetchOffer('nevtelen', config, reply({ ...offer, url: 'javascript:alert(1)' }))).toBeNull()
    expect(await fetchOffer('nevtelen', config, reply(offer, 500))).toBeNull()
    expect(await fetchOffer('nevtelen', config, async () => { throw new Error('nincs hálózat') })).toBeNull()
  })

  it('a keretben az aktuális oldal útvonala kerül a visszatérés helyére', async () => {
    const frame = await fetchFrame('nevtelen', '/minta/oldal', config, reply({
      css: '.kk{}',
      header: `<a href="/belepes?vissza=${RETURN_PLACEHOLDER}">Belépés</a>`,
      footer: '<p>Vikingo</p>',
    }))
    expect(frame.header).toBe('<a href="/belepes?vissza=%2Fminta%2Foldal">Belépés</a>')
    expect(frame.css).toBe('.kk{}')
  })

  it('ha a Kincstár nem válaszol, üres keretet ad, hibát nem dob', async () => {
    expect(await fetchFrame('aktiv', '/minta', config, reply({}, 503))).toEqual(EMPTY_FRAME)
    expect(await fetchFrame('aktiv', '/minta', config, reply({ css: 1 }))).toEqual(EMPTY_FRAME)
  })
})

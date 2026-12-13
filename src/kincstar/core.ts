import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

/**
 * Kincstár-készlet: a Fegyvertár-tagoknak szóló mini appok ebből tudják meg, ki a látogató.
 *
 * A mini app a `kincstar.vikingo.hu` alatt él, és minden kérése a Kincstáron megy át. A Kincstár
 * a saját sütijét kiveszi a kérésből, és helyette egy RS256-tal aláírt, 60 másodpercig érvényes
 * igazolást tesz bele a látogatóról (`x-kincstar-viewer` fejléc). A mini appnak így nincs
 * belépése, munkamenete és sütije: csak ezt az igazolást ellenőrzi a Kincstár nyilvános kulcsával.
 *
 * Ha a fejléc hiányzik vagy hibás (például valaki a mini app saját `*.vercel.app` címét nyitja
 * meg), a látogató névtelennek számít: inkább kevesebbet lát, mint többet.
 */

export const KINCSTAR_VIEWER_HEADER = 'x-kincstar-viewer'
/** A Kincstár ebben adja át az eredeti kérés útvonalát (a mini app útvonalával együtt), a visszatéréshez. */
export const KINCSTAR_PATH_HEADER = 'x-kincstar-path'
export const DEFAULT_KINCSTAR_URL = 'https://kincstar.vikingo.hu'
/** A keretben ennek a helyére kerül az aktuális oldal útvonala, hogy belépés után a tag ide térjen vissza. */
export const RETURN_PLACEHOLDER = '__KINCSTAR_VISSZA__'

/**
 * - nevtelen: nincs belépve.
 * - kulso: igazolta az e-mail címét, de nincs Fegyvertár-fiókja (pl. vásárló).
 * - nem_aktiv: van Fegyvertár-fiókja, de nincs élő tagsága.
 * - aktiv: aktív tag.
 * - munkatars: Vikingo munkatárs.
 */
export type KincstarState = 'nevtelen' | 'kulso' | 'nem_aktiv' | 'aktiv' | 'munkatars'

export type KincstarViewer =
  | { state: 'nevtelen' }
  | {
      state: 'kulso' | 'nem_aktiv' | 'aktiv' | 'munkatars'
      /**
       * Stabil azonosító: a tag Circle-azonosítója, vagy előtagos azonosító annál, akinek nincs
       * (`vendeg:…`, `munkatars:…`, előnézetben `elonezet:…`). A mini app ehhez kösse a saját adatait.
       */
      sub: string
      email: string
      name: string
    }

export type KnownViewer = Exclude<KincstarViewer, { state: 'nevtelen' }>

export const ANONYMOUS: KincstarViewer = { state: 'nevtelen' }

export interface KincstarConfig {
  /** A Kincstár címe. Alapból a `KINCSTAR_URL` környezeti változó, annak híján az éles cím. */
  url?: string
  /** A mini app azonosítója a Kincstár jegyzékében (pl. `mellekletek`). Alapból a `KINCSTAR_APP` változó. */
  app?: string
}

export interface ResolvedKincstarConfig {
  url: string
  app: string
}

type Env = Record<string, string | undefined>

// Regex helyett ciklus: a `/\/+$/` hosszú, perjel-sorozatos bemeneten négyzetes idejű (CodeQL js/polynomial-redos).
function kincstarUrl(options: KincstarConfig, env: Env): string {
  let url = options.url ?? env.KINCSTAR_URL ?? DEFAULT_KINCSTAR_URL
  while (url.endsWith('/')) url = url.slice(0, -1)
  return url
}

export function resolveKincstarConfig(options: KincstarConfig = {}, env: Env = process.env): ResolvedKincstarConfig {
  const url = kincstarUrl(options, env)
  const app = options.app ?? env.KINCSTAR_APP ?? ''
  if (!/^[a-z0-9-]{1,64}$/.test(app)) {
    throw new Error(
      'kincstar_app_missing: add meg a mini app azonosítóját (KINCSTAR_APP környezeti változó vagy { app }), ' +
        'pontosan úgy, ahogy a Kincstár jegyzékében szerepel.',
    )
  }
  return { url, app }
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

function getJwks(url: string) {
  let jwks = jwksCache.get(url)
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${url}/.well-known/jwks.json`), { timeoutDuration: 8000 })
    jwksCache.set(url, jwks)
  }
  return jwks
}

const KNOWN_STATES = new Set(['kulso', 'nem_aktiv', 'aktiv', 'munkatars'])

/**
 * A Kincstár igazolásának ellenőrzése: aláírás, kibocsátó, címzett (ez a mini app) és lejárat.
 * Hibás igazolásra kivételt dob; a `getViewer` ezt névtelen látogatóra fordítja.
 *
 * @param keys Tesztekhez: saját kulcsforrás a Kincstár nyilvános kulcsai helyett.
 */
export async function verifyViewerToken(
  token: string,
  config: ResolvedKincstarConfig,
  keys: JWTVerifyGetKey = getJwks(config.url),
): Promise<KnownViewer> {
  const { payload } = await jwtVerify(token, keys, {
    issuer: config.url,
    audience: config.app,
    algorithms: ['RS256'],
    clockTolerance: 5,
  })

  // A Kincstár ugyanezzel a kulccsal külső oldalakra szóló, átlépésre való igazolást is aláír
  // (`use: "atlepes"`). Az nem a mini appoknak szól, itt nem fogadjuk el.
  if (payload.use !== undefined) throw new Error('invalid_token_use')

  const { state, sub, email, name } = payload
  if (typeof state !== 'string' || !KNOWN_STATES.has(state) || typeof sub !== 'string' || typeof email !== 'string') {
    throw new Error('invalid_token_claims')
  }
  return { state: state as KnownViewer['state'], sub, email, name: typeof name === 'string' ? name : '' }
}

/**
 * Próbalátogató helyi fejlesztéshez: `KINCSTAR_DEV_VIEWER=aktiv` (vagy `kulso`, `nem_aktiv`, `munkatars`, `nevtelen`).
 * Élesben soha nem kapcsol be, akkor sem, ha a változó véletlenül be van állítva.
 */
export function devViewer(env: Env = process.env): KincstarViewer | null {
  const value = env.KINCSTAR_DEV_VIEWER
  if (!value || env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production') return null
  if (value === 'nevtelen') return ANONYMOUS
  if (!KNOWN_STATES.has(value)) return null
  const state = value as KnownViewer['state']
  return state === 'munkatars'
    ? { state, sub: 'munkatars:proba@vikingo.hu', email: 'proba@vikingo.hu', name: 'Próba Munkatárs' }
    : { state, sub: '0', email: 'proba@pelda.hu', name: 'Próba Tag' }
}

export type Gate =
  /** Aktív tag vagy munkatárs: a művelet elvégezhető. */
  | { ok: true; viewer: KnownViewer }
  /** `belepes`: nincs belépve. `tagsag`: belépett, de nincs élő tagsága (vagy Fegyvertár-fiókja sincs). */
  | { ok: false; reason: 'belepes' | 'tagsag'; viewer: KincstarViewer }

/** Elérheti-e a látogató a tagoknak szóló műveletet. A munkatárs tagság nélkül is. */
export function gate(viewer: KincstarViewer): Gate {
  if (viewer.state === 'aktiv' || viewer.state === 'munkatars') return { ok: true, viewer }
  return { ok: false, reason: viewer.state === 'nevtelen' ? 'belepes' : 'tagsag', viewer }
}

/** Csak a Kincstár címe alatti, saját útvonalra engedünk visszatérni. */
function safePath(path: string): string {
  return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : '/'
}

/**
 * A Kincstár belépőoldalának címe. Belépés után a tag a megadott útvonalra tér vissza.
 *
 * @param returnPath A teljes útvonal a Kincstár címe alatt, a mini app útvonalával együtt (pl. `/mellekletek/logo`).
 */
export function loginUrl(returnPath: string, options: KincstarConfig = {}, env: Env = process.env): string {
  const url = kincstarUrl(options, env)
  return `${url}/belepes?vissza=${encodeURIComponent(safePath(returnPath))}`
}

export interface KincstarOffer {
  title: string
  text: string
  /** A gomb felirata. */
  button: string
  /** Ahová a gomb visz: a tagság megújítása, vagy a Fegyvertár bemutató oldala. */
  url: string
}

export interface KincstarFrame {
  /** A keret saját stílusa: a mini app egy `<style>` elembe teszi. */
  css: string
  header: string
  footer: string
}

export const EMPTY_FRAME: KincstarFrame = { css: '', header: '', footer: '' }

type FetchLike = (input: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>

async function getJson(url: string, revalidate: number, fetcher: FetchLike): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(5000), next: { revalidate } })
    if (!res.ok) return null
    const body: unknown = await res.json()
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * Az aktuális ajánlat a Kincstárból: annak mutatjuk, aki nem éri el a tagoknak szóló műveletet.
 * A szöveg és a link egy helyen él, árváltozáskor a mini appokhoz nem kell nyúlni.
 * Ha a Kincstár nem válaszol, null: a mini app ilyenkor saját, egyszerű szöveget mutasson.
 */
export async function fetchOffer(
  state: KincstarState,
  config: ResolvedKincstarConfig,
  fetcher: FetchLike = fetch,
): Promise<KincstarOffer | null> {
  const body = await getJson(`${config.url}/api/ajanlat?app=${config.app}&allapot=${state}`, 300, fetcher)
  if (!body) return null
  const { title, text, button, url } = body
  if (typeof title !== 'string' || typeof text !== 'string' || typeof button !== 'string' || typeof url !== 'string') {
    return null
  }
  // A link csak https lehet: a választ a mini app gombként teszi ki.
  return url.startsWith('https://') ? { title, text, button, url } : null
}

/**
 * A Kincstár fejléce és lábléce a mini app tartalma köré. Egy helyen él, a Kincstárban:
 * ha ott változik a menü, minden mini appon azonnal megváltozik, újratelepítés nélkül.
 * Ha a Kincstár nem válaszol, üres keretet ad, a mini app tartalma így is megjelenik.
 *
 * @param returnPath Az aktuális oldal teljes útvonala: a fejléc Belépés linkje ide hozza vissza a tagot.
 */
export async function fetchFrame(
  state: KincstarState,
  returnPath: string,
  config: ResolvedKincstarConfig,
  fetcher: FetchLike = fetch,
): Promise<KincstarFrame> {
  const body = await getJson(`${config.url}/api/keret?app=${config.app}&allapot=${state}`, 60, fetcher)
  if (!body) return EMPTY_FRAME
  const { css, header, footer } = body
  if (typeof css !== 'string' || typeof header !== 'string' || typeof footer !== 'string') return EMPTY_FRAME
  const back = encodeURIComponent(safePath(returnPath))
  return {
    css,
    header: header.split(RETURN_PLACEHOLDER).join(back),
    footer: footer.split(RETURN_PLACEHOLDER).join(back),
  }
}

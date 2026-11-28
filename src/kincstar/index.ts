import { headers } from 'next/headers'
import {
  ANONYMOUS,
  devViewer,
  fetchFrame,
  fetchOffer,
  gate,
  KINCSTAR_VIEWER_HEADER,
  resolveKincstarConfig,
  verifyViewerToken,
  type Gate,
  type KincstarConfig,
  type KincstarFrame,
  type KincstarOffer,
  type KincstarViewer,
} from './core'

export {
  ANONYMOUS,
  DEFAULT_KINCSTAR_URL,
  KINCSTAR_VIEWER_HEADER,
  gate,
  loginUrl,
  verifyViewerToken,
  type Gate,
  type KincstarConfig,
  type KincstarFrame,
  type KincstarOffer,
  type KincstarState,
  type KincstarViewer,
  type KnownViewer,
} from './core'

/**
 * Ki a látogató? Server Componentben, Route Handlerben és Server Actionben hívható.
 *
 * Soha nem dob hibát a látogató miatt: hiányzó vagy hibás igazolásnál névtelen látogatót ad.
 * Helyi fejlesztésnél a `KINCSTAR_DEV_VIEWER` változóval választható próbalátogató.
 */
export async function getViewer(options: KincstarConfig = {}): Promise<KincstarViewer> {
  const dev = devViewer()
  if (dev) return dev

  const token = (await headers()).get(KINCSTAR_VIEWER_HEADER)
  if (!token) return ANONYMOUS
  try {
    return await verifyViewerToken(token, resolveKincstarConfig(options))
  } catch (error) {
    console.warn('[kincstar] az igazolás nem érvényes, a látogató névtelennek számít:', error)
    return ANONYMOUS
  }
}

/**
 * Tagoknak szóló művelet elejére. Aktív tagot és munkatársat továbbenged (`ok: true`);
 * másnál megmondja, miért nem (`belepes` vagy `tagsag`), a mini app ebből mutat belépést vagy ajánlatot.
 *
 * A zárást mindig a szerveren kell elvégezni (itt), nem a felületen: a gomb elrejtése nem védelem.
 */
export async function requireActive(options: KincstarConfig = {}): Promise<Gate> {
  return gate(await getViewer(options))
}

/** Az aktuális ajánlat a látogató állapotához (belépés vagy megújítás). Null, ha a Kincstár nem válaszol. */
export async function getOffer(options: KincstarConfig = {}): Promise<KincstarOffer | null> {
  const viewer = await getViewer(options)
  return fetchOffer(viewer.state, resolveKincstarConfig(options))
}

/**
 * A Kincstár fejléce és lábléce. A mini app gyökér-elrendezése a tartalma köré teszi.
 *
 * @param returnPath Az aktuális oldal teljes útvonala a Kincstár címe alatt (pl. `/mellekletek/logo`).
 */
export async function getFrame(returnPath: string, options: KincstarConfig = {}): Promise<KincstarFrame> {
  const viewer = await getViewer(options)
  return fetchFrame(viewer.state, returnPath, resolveKincstarConfig(options))
}

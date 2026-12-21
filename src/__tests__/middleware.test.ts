import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { vikingoAuth } from '../next/middleware'
import { vikingoEdgeAuth } from '../edge/middleware'

// Az auto-register háttérhívását a middleware a futtatókörnyezet `waitUntil`-jára bízza,
// különben a Vercel a válasz után lefagyasztja a függvényt, és a hívás időtúllépéssel hal el.
describe('auto-register waitUntil', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.stubEnv('VIKINGO_AUTH_REGISTRATION_TOKEN', 'test-token')
    vi.stubEnv('VERCEL_ENV', 'production')
    fetchMock = vi.fn(async (_url: string) =>
      new Response(JSON.stringify({ callback_urls: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('next: a regisztráció promise-át átadja a waitUntil-nak, és hostonként egyszer hív', async () => {
    const middleware = vikingoAuth({ appId: 'test-app' })
    const waitUntil = vi.fn()
    const req = () => new NextRequest('https://next-teszt.example.com/auth/login', { headers: { host: 'next-teszt.example.com' } })

    await middleware(req(), { waitUntil })
    expect(waitUntil).toHaveBeenCalledTimes(1)
    const promise = waitUntil.mock.calls[0]![0] as Promise<void>
    await promise

    await middleware(req(), { waitUntil })
    expect(waitUntil.mock.calls[1]![0]).toBe(promise)

    const registerCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('/register/test-app'))
    // egy GET (ellenőrzés) + egy PATCH (az új callback felvétele), a második kérés már nem hív
    expect(registerCalls).toHaveLength(2)
  })

  it('next: waitUntil nélkül is működik (régi hívók)', async () => {
    const middleware = vikingoAuth({ appId: 'test-app' })
    const res = await middleware(new NextRequest('https://next-regi.example.com/auth/login', { headers: { host: 'next-regi.example.com' } }))
    expect(res.status).toBe(307)
  })

  it('edge: a ctx.waitUntil-t használja', async () => {
    const middleware = vikingoEdgeAuth({ appId: 'test-app' })
    const waitUntil = vi.fn()
    await middleware(new Request('https://edge-teszt.example.com/auth/login', { headers: { host: 'edge-teszt.example.com' } }), { waitUntil })
    expect(waitUntil).toHaveBeenCalledTimes(1)
    await (waitUntil.mock.calls[0]![0] as Promise<void>)
  })

  it('preview környezetben nem regisztrál és nem hív waitUntil-t', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    const middleware = vikingoAuth({ appId: 'test-app' })
    const waitUntil = vi.fn()
    await middleware(new NextRequest('https://preview.example.com/auth/login', { headers: { host: 'preview.example.com' } }), { waitUntil })
    expect(waitUntil).not.toHaveBeenCalled()
  })
})

# AGENTS.md — vikingo-auth-client

Kliens oldali npm csomag a `vikingoauth.hu` szerverhez. Drop-in Google Workspace SSO Next.js + Vercel edge + Node CLI alkalmazásokhoz.

Csomag: `@vikingokft/auth-client` (**public npm**, `registry.npmjs.org`, scope `@vikingokft`). Auth nélkül pull-olható consumer oldalon. v0.5.0 és korábbi verziók GitHub Packages-en voltak (ott nem frissülnek tovább).

---

## Alcsomagok

`package.json` `exports` mező 3 entry pointot exportál:

| Import | Kinél használd | Runtime |
|---|---|---|
| `@vikingokft/auth-client` | core API hívások, alacsony szintű | bárhol |
| `@vikingokft/auth-client/next` | Next.js 14+ App/Pages Router | edge middleware + server components |
| `@vikingokft/auth-client/edge` | Next.js NÉLKÜLI Vercel projekt, Cloudflare Worker, Deno Deploy | bármely Web API edge runtime |
| `@vikingokft/auth-client/cli` | Node CLI eszközök | Node 20+ runtime, `node:http` localhost callback |
| `@vikingokft/auth-client/kincstar` | **Kincstár mini appok** (Fegyvertár-tagok felismerése), Next.js | server components, route handlers, server actions |
| `@vikingokft/auth-client/kincstar/core` | ugyanez Next.js nélkül | bárhol |

A Kincstár-rész **független a munkatársi belépéstől**: nem a vikingoauth.hu-val beszél, hanem a Kincstár (`kincstar.vikingo.hu`) aláírt `x-kincstar-viewer` fejlécét ellenőrzi annak nyilvános kulcsával. Nincs benne süti és munkamenet. A `use` mezőt viselő igazolást (a Kincstár külső oldalakra szóló átlépése) szándékosan elutasítja.

`next` peer dependency **opcionális** — CLI/edge appok nem húzzák be.

---

## Architektúra

```
client app                    @vikingokft/auth-client                vikingoauth.hu
─────────────                 ───────────────────────                ──────────────
no session cookie?
  middleware/getUser ─────▶ buildAuthorizeUrl ────────▶ /authorize
                                                            │
                                                            ▼
                                                        Google OAuth
                                                            │
  middleware /auth/callback ◀─────────────────────────  /callback
                              code in query string
                                                       (single-use code,
                                                        TTL 120s)
  middleware ──── exchangeCodeForToken ──────────────▶ /token
              ◀── { access_token: JWT, user } ────────  RS256 sign
                                                            │
  verifyAuthJwt (JWKS-sel) ◀── /jwks.json ────────────────  publik key
              │
              ▼
  packSession (HS256, derived key) ──▶ httpOnly cookie ✓

Subsequent requests:
  middleware ──unpackSession (HMAC + szerver-JWT RS256 verify) ───▶ session valid?
              ───── periodikus /sync (300s) ──▶ /sync ──▶ {active|suspended|deleted}
```

---

## Két különböző JWT a rendszerben

| JWT típus | Algoritmus | Kibocsátó | Cél |
|---|---|---|---|
| **Auth-server JWT** | RS256 | `vikingoauth.hu` | A `/token` endpoint adja vissza. Aszimmetrikus — kliensek csak verifikálni tudják (JWKS), kibocsátani nem. Audience = `app_id`. |
| **Session cookie JWT** | HS256 | a kliens app maga | HttpOnly Secure SameSite=Lax cookie. Tartalma: a szerver-JWT (`t`) + utolsó sync (`s`). A HMAC kulcs titok nélkül az `appId`-ből jön, ezért ÖNMAGÁBAN NEM véd; a valódi védelem a benne lévő szerver-JWT kérésenkénti RS256-ellenőrzése (v0.13.0+). |

A flow: Google → szerver-JWT (RS256) → a kliens a sütibe csomagolja, és minden kérésnél a gyorsítótárazott JWKS-sel ellenőrzi (nincs szerverhívás kérésenként, csak ritka JWKS-lekérés).

---

## Fájlstruktúra

```
src/
  index.ts                    core re-exports
  core/
    config.ts                 AuthConfig, resolveConfig, appId/clientSecret resolution + Vercel env fallbacks
    types.ts                  AuthedUser, TokenResponse, SyncResponse, Session
    verify.ts                 verifyAuthJwt (remote JWKS + jose jwtVerify)
    api.ts                    exchangeCodeForToken, syncUserStatus, buildAuthorizeUrl
    session.ts                packSession/unpackSession: HS256 wrapper a szerver-JWT körül, unpackkor verifyAuthJwt
  next/
    index.ts                  public re-export
    middleware.ts             vikingoAuth() — NextRequest → NextResponse, lazy config resolution
    server.ts                 getUser, requireUser, getUserFromHeaders (Server Component helpers)
  edge/
    index.ts                  public re-export
    middleware.ts             vikingoEdgeAuth() — standard Web Request → Response, lazy config
  kincstar/
    core.ts                   igazolás ellenőrzése, kapu, ajánlat és keret lekérése (Next nélkül)
    index.ts                  getViewer, requireActive, getOffer, getFrame (next/headers)
  cli/
    index.ts                  requireSSO() — localhost callback (default port 53781), token cache ~/.vikingo/<appId>.json
```

---

## Config resolution sorrendje (`resolveConfig`)

| Mező | Forrás priority |
|---|---|
| `appId` | (1) `cfg.appId` arg (2) `process.env.VIKINGO_AUTH_APP_ID` (3) `process.env.VERCEL_GIT_REPO_SLUG` (4) `process.env.VERCEL_PROJECT_PRODUCTION_URL` subdomain (5) `process.env.VERCEL_URL` subdomain |
| `clientSecret` | (1) `cfg.clientSecret` arg (2) `process.env.VIKINGO_AUTH_CLIENT_SECRET` (3) **undefined** (public client model) |
| `sessionSecret` | csak ha explicit, máskülönben derived |
| `authServer` | default `https://vikingoauth.hu` |
| `sessionCookieName` | default `vikingo_auth` |
| `syncIntervalSeconds` | default `300` (5 perc) |

A config **lazy** — csak az első request-kor resolválódik (modulbetöltéskor NEM, mert pl. `VERCEL_GIT_REPO_SLUG` nem mindig elérhető module init-kor edge runtime-ban).

---

## Public client model (v0.4.0+)

`clientSecret` **opcionális**. Ha nincs:
- A `/token` és `/sync` requestek nem küldenek `client_secret` mezőt
- A szerver csak az `app_id` és callback URL match-et nézi
- A session cookie aláíró kulcs `appId`-ből deriválódik HKDF-SHA256-tal. **Ez nyilvános adatból jön, tehát nem titok**: a süti valódiságát a benne hordozott szerver-JWT RS256-ellenőrzése adja (v0.13.0). 0.12.1-ig ez hiányzott, és a süti belépés nélkül hamisítható volt (2026-12-13).

**Védelmi rétegek a public model-ben**:
1. Workspace SSO (Google csak vikingo Workspace user-eket enged)
2. Regisztrált `callback_urls` (code csak oda mehet)
3. Single-use 120s TTL auth code (256-bit entrópia)
4. Rate limit (20 req/IP/perc)
5. Periodikus `/sync` user state check

Belső, Workspace-en belül használt eszközökhöz **bőven elégséges**.

---

## Publikálás

Public npm (`registry.npmjs.org`), scope `@vikingokft`, `access: public`.

```bash
# Bump verzió + changelog
# Edit: package.json version, CHANGELOG.md
git tag v0.x.y && git push --tags
# → GitHub Actions publish.yml → npm publish (public registry)
```

**Auth a publikáláshoz**: **npm Trusted Publishing (OIDC)**. A workflow `id-token: write` permission-nel fut, az `npm` CLI runtime-ban OIDC tokent cserél npm-nél → nincs `NPM_TOKEN` secret, nincs lejárat, nincs rotáció.

Ha a Trusted Publisher beállítást újra kell konfigurálni: https://www.npmjs.com/package/@vikingokft/auth-client/access → Trusted Publisher → Publisher: GitHub Actions, Org: `vikingokft`, Repo: `vikingo-auth-client`, Workflow: `publish.yml`.

**Auth a fogyasztáshoz** (klienseknek): **nincs**. Public csomag, `npm install` elegendő.

**Provenance**: BE van kapcsolva (`publishConfig.provenance: true`). Minden publish aláírt sigstore attestation-t generál, az npm csomag oldalán látszik a "Built and signed on GitHub Actions" badge.

---

## Frissítési flow

`@vikingokft/auth-client` új release → minden consumer repó Dependabot-ja észreveszi (napi check):

- **Patch (0.x.y → 0.x.y+1)**: PR auto-merge ha CI zöld
- **Minor / Major**: manuális review

A consumer repók `.github/dependabot.yml` config-ja csoportba szedi a `@vikingokft/*` PR-eket.

---

## Kritikus tudnivalók

1. **Session key derivation v0.4.0-ban**: ha sem `clientSecret`, sem `sessionSecret` nincs → derived `appId`-ből (HKDF info `vikingo-auth-session-v1`). Ez determinisztikus, app-specifikus, és a session cookie még mindig HMAC-aláírt.

2. **ESM-only**: a csomag `"type": "module"`. Régi CommonJS Next.js project-be dynamic import kell. Next.js 14+ ESM natívan támogatott.

3. **Lazy config**: a middleware moduljának betöltésekor NEM resolválódik a config (régen igen, ez okozta a `MIDDLEWARE_INVOCATION_FAILED`-et v0.3.0-ban). Most első request-kor cache-elődik.

4. **CLI cache**: `~/.vikingo/<appId>.json`, mode `0o600`. Tartalom: token + user + savedAt. Lejárt token esetén automatikusan újra-bejelentkezik.

5. **Vercel `VERCEL_GIT_REPO_SLUG`** csak akkor available, ha a project Git Integration-nel van linkelve. Vercel CLI deploy esetén nem mindig. Fallback: `VERCEL_PROJECT_PRODUCTION_URL` parsing.

6. **Backwards compat**: `clientSecret` opció megmaradt. Ha valaki külső appot köt be (nem belső), tudja használni a hagyományos secret-es flow-t.

8. **Soha ne bízz a süti tartalmában a szerver-JWT ellenőrzése nélkül** (2026-12-13): a 0.12.1-ig a süti a user adatait a nyilvános appId-ből származó kulccsal aláírva tárolta, így bárki tetszőleges e-maillel belépés nélkül bejutott minden titok nélküli appba, és a jövőbeli `lastSyncedAt` a /sync-et is kikapcsolta. Az `unpackSession` ezért a sütiben lévő szerver-JWT-t minden kérésnél ellenőrzi, és a jövőbeli sync-időt eldobja. Új session-mezőt csak úgy vezess be, hogy a szerver aláírt tokenjéből jöjjön, ne a kliens HMAC-jából. Hibás beállításnál a middleware zár (500), nem enged át.

7. **Middleware file location (Next.js gotcha)**: ha a consumer app `src/app/` vagy `src/pages/` struktúrát használ, a middleware-t (Next 16-ban `proxy.ts`) **`src/`**-be kell tenni. A repo gyökerében lévő `middleware.ts`-t a Next.js build **csendben kihagyja** — nincs error, a build zöld, csak a `.next/server/middleware-manifest.json` `"middleware": {}`-t tartalmaz, és a deploy SSO nélkül megy ki. Ha `src/` nincs a projektben, akkor a gyökérbe kell. Diagnosztika: nézd meg a build után a `middleware-manifest.json`-t.

---

## Konvenciók

- **Identifierek**: angol (camelCase / PascalCase). Public API export, type, függvénynév angolul.
- **Kommentek**: magyarul, csak ha a *miért* nem-triviális. Ne magyarázd el a *mit* — a név megteszi.
- **User-facing szöveg** (README, CHANGELOG, MIGRATION, error message-ek): magyarul.
- **Strict TypeScript**: `noUncheckedIndexedAccess`, `verbatimModuleSyntax`.
- **Build**: `tsc -p tsconfig.build.json` → `dist/` (declaration + sourcemap).
- **Test**: vitest, `npm test`. Új feature-höz teszt kötelező.
- **Commit üzenetek**: angol imperatívusz, `feat:` / `fix:` / `chore:` / `docs:`.

---

## Tipikus változtatások

| Mit | Hova |
|---|---|
| Új env var fallback `appId`-hez | `src/core/config.ts` `resolveAppId` |
| Új middleware option | mindkét middleware-ben + `VikingoAuthOptions` / `VikingoEdgeAuthOptions` |
| Új session field | `src/core/types.ts` `Session` + a packSession aktualizál |
| CLI port változtatás | `src/cli/index.ts` default `localPort` |
| Új JWT claim támogatás | `src/core/verify.ts` `verifyAuthJwt` + `src/core/types.ts` |
| Auto-register viselkedés | `src/core/api.ts` `autoRegisterApp` + a két middleware indítóblokkja |
| Új release | `package.json` version bump + `CHANGELOG.md` szekció + `MIGRATION.md` ha breaking → push main → npm publish auto (GitHub Actions, Trusted Publishing) |

---

## Cross-repo workflow

Ez a csomag a [`vikingo-auth-server`](https://github.com/vikingokft/vikingo-auth-server) endpoint-jaira épít. A teljes "új feature bevezetése" workflow a **server CLAUDE.md "Új feature bevezetése (cross-repo workflow)"** szekciójában él — az a kanonikus referencia.

Pár csomag-specifikus szabály:

- **Server-funkciókhoz mindig csak akkor adj hozzá kliens-támogatást, amikor a server már live**. Pl. új `/sync` query param használata előtt: deploy a server, csak utána publish a kliens minor release-t.
- **Backwards compat**: új public API-k (export, options) MINOR bump (0.x → 0.x+1). Régi API jelszintű viselkedés-változás MAJOR. A `Session` típus mező-hozzáadás MINOR (csak read-only); mező-törlés MAJOR.
- **Kompatibilitási mátrix**: a server CLAUDE.md verzió-tábláját kell vezetni — itt nem duplikáljuk.

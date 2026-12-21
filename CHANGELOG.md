# Changelog

## [Unreleased]

## [0.13.1] - 2026-12-21

### Javítva
- **Az auto-register nem hal el időtúllépéssel.** A middleware a háttérben futó regisztrációt eddig senkire nem bízta, ezért a Vercel a válasz után lefagyasztotta a függvényt, és a hívás a következő ébredéskor `TimeoutError`-ral elhalt. Ez minden új példánynál megismétlődött: a Timerben 5 nap alatt 1208 `auto-register failed (will retry)` hibasor lett belőle, pedig a vikingoauth.hu 0,2 másodperc alatt válaszol. A `vikingoAuth` mostantól a második argumentumként kapott `NextFetchEvent` `waitUntil`-jával tartja életben a hívást. Ezt a Next.js a `middleware.ts`-ben és a Next 16 `proxy.ts`-ben is átadja, így kódváltozás nem kell. A `vikingoEdgeAuth` opcionális második argumentumként fogad egy `{ waitUntil }` kontextust (Vercel edge: a függvény 2. argumentuma; Cloudflare: a fetch-handler `ctx`-je).

## [0.13.0] - 2026-12-13

### Biztonság
- **Hamisítható session-süti javítva (súlyos).** Ha az appban nem volt `VIKINGO_AUTH_CLIENT_SECRET` (a public client modellben ez az alap), a süti aláíró kulcsa a `vikingo-auth:<appId>` szövegből jött. Az appId nyilvános, mert látszik a belépési linkben, így bárki belépés nélkül készíthetett érvényes sütit tetszőleges e-mail címmel. A jövőbeli `lastSyncedAt` miatt a `/sync` sem futott le, így a hamis munkamenet a letiltás után is élt. Mostantól a süti a szerver RS256-tal aláírt tokenjét hordozza, és az `unpackSession` minden kérésnél ellenőrzi a szerver nyilvános kulcsával (JWKS). Ehhez nem kell titkos kulcs és új beállítás sem.
- A jövőbeli `lastSyncedAt` értéket a csomag eldobja, így a `/sync` nem kerülhető meg.
- Hibás beállításnál (pl. hiányzó appId) a middleware 500-at ad, és nem engedi tovább a kérést. Eddig védelem nélkül átengedte.
- A `VIKINGO_AUTH_SESSION_SECRET` környezeti változót a csomag most valóban beolvassa. A README eddig is ezt állította, de csak a `sessionSecret` opció működött.

### Hozzáadva
- Next 16 támogatás: a `vikingoAuth` a `proxy.ts`-ben is működik (Node runtime), a README ezt mutatja. A `middleware.ts` (Next 14–15, Edge) változatlanul működik. Végigpróbálva Next 14.2-n és 16.5-ön.
- `Session.token`: a szerver tokenje, amiből a munkamenet készült.

### Migráció
A frissítés után a meglévő sütik érvénytelenek (a formátumuk megváltozott), ezért minden felhasználónak **egyszer újra be kell lépnie**. Ez a Google-fiókkal egy kattintás. Kódváltozás nem kell; `^0.8`–`^0.12`-ről: `npm i @vikingokft/auth-client@^0.13.0`, majd deploy.


## [0.12.1] - 2026-12-13

### Biztonság
- A CLI a böngészőt shell nélkül nyitja meg (`spawn`, argumentumként átadott URL), így az URL-ben lévő idézőjel vagy `&` nem futhat parancsként (CodeQL `js/shell-command-constructed-from-input`). Windowson `rundll32 url.dll,FileProtocolHandler` a `start` helyett.
- A Kincstár-cím végéről a perjeleket ciklus vágja le a `/\/+$/` regex helyett, ami hosszú bemeneten négyzetes ideig futott (CodeQL `js/polynomial-redos`).
- A CI workflow csak olvasási jogot kap (`permissions: contents: read`).
- Függőségek frissítése a Dependabot-riasztások miatt (49 nyitott riasztás, mind fejlesztői függőségben). Fejlesztői: `next` `^16.5.1`, `vitest` `^5.1.2`, `typescript` `^7.0.2`. Futásidejű: `jose` `^6.3.1`. A frissítés önmagában nem változtatta meg a lefordított kódot (JS és `.d.ts`), a `next` peer dependency továbbra is `>=14.0.0`, a régi Next-verziós appok ugyanúgy használhatják.

## [0.12.0] - 2026-11-28

### Hozzáadva
- **Ötödik látogató-állapot a Kincstár-készletben: `kulso`.** A Kincstár azt is belépteti, akinek nincs Fegyvertár-fiókja, ha egy eszköz szerint jár neki (pl. van számlája). Ő `kulso` állapotot kap: igazolt e-mail cím, tagság és Fegyvertár-fiók nélkül. A `requireActive()` nála `tagsag` okkal zár, az ajánlat a Fegyvertár bemutató oldalára visz.

### Migráció
A `0.11.0` a `kulso` állapotú látogatót névtelennek látja (az ismeretlen állapotú igazolást elutasítja), tehát régi készlettel sem ér el többet a kelleténél. Aki `switch`-csel vagy objektummal kezeli a `viewer.state` értékeit, vegye fel az új állapotot.

## [0.11.0] - 2026-11-28

### Hozzáadva
- **Kincstár-készlet** (`@vikingokft/auth-client/kincstar`): a Fegyvertár-tagoknak szóló mini appok ebből tudják meg, ki a látogató. A mini app a `kincstar.vikingo.hu` alatt él, és a Kincstár minden kérésébe aláírt igazolást tesz a látogatóról; a mini appnak nincs saját belépése, munkamenete és sütije.
  - `getViewer()`: a látogató állapota (`nevtelen`, `nem_aktiv`, `aktiv`, `munkatars`) és adatai, a Kincstár nyilvános kulcsával ellenőrizve. Hiányzó vagy hibás igazolásnál névtelen látogatót ad, hibát nem dob.
  - `requireActive()`: tagoknak szóló művelet elejére; megmondja, továbbmehet-e a látogató, és ha nem, belépés vagy tagság hiányzik.
  - `loginUrl(vissza)`: a Kincstár belépőoldalának címe, ahonnan a tag ugyanoda tér vissza.
  - `getOffer()`: az aktuális ajánlat szövege és linkje a Kincstárból.
  - `currentPath()`: az aktuális oldal útvonala a Kincstár címe alatt, a belépés utáni visszatéréshez.
  - `getFrame()`: a Kincstár fejléce és lábléce a mini app tartalma köré. Egy helyen él, a Kincstárban, így a menü változása minden mini appon azonnal megjelenik.
  - Próbalátogató helyi fejlesztéshez: `KINCSTAR_DEV_VIEWER=aktiv` (élesben soha nem kapcsol be).
- `@vikingokft/auth-client/kincstar/core`: ugyanez Next.js nélkül (ellenőrzés, kapu, lekérések), más futtatókörnyezethez és tesztekhez.

### Migráció
Nincs törő változás. A munkatársi belépés (`/next`, `/edge`, `/cli`) nem változott; aki a Kincstár-részt nem használja, annak a kódja be sem töltődik.

## [0.10.0] - 2026-06-23

### Hozzáadva
- **Reziliens fetch minden auth-szerver hívásra** (`src/core/fetch.ts` → `resilientFetch`). Minden `vikingoauth.hu` felé menő kérés mostantól **timeoutot** (`AbortSignal.timeout`) és **átmeneti kapcsolati hibára korlátozott retry-t** kap:
  - `exchangeCodeForToken` (`/token`): 8s timeout, 1 retry
  - `syncUserStatus` (`/sync`): 5s timeout, 1 retry
  - `autoRegisterApp` (`/register` GET/PATCH/POST): 5s timeout, 2 retry (fire-and-forget hívó)
  - JWKS-lekérés (`verify.ts`, jose `createRemoteJWKSet`): `timeoutDuration: 8000`
- A retry **kizárólag transport-szintű hibára** fut (ECONNRESET, ETIMEDOUT, ECONNREFUSED, EAI_AGAIN, EPIPE, undici connect/socket hibák, valamint a timeout abortja). HTTP-státuszra (4xx/5xx) **nincs** retry — azt változatlanul a hívó `!res.ok` ága kezeli, így a szerver-oldali elutasítás szemantikája nem változik.

### Miért
A `vikingoauth.hu` Cloudflare Workers-en fut, a TLS a CF edge-én terminálódik. Egy átmeneti edge-reset néha a TLS-kézfogás közben jelentkezik (`Client network socket disconnected before secure TLS connection was established`, ECONNRESET) — ilyenkor a kérés el sem indul. Eddig timeout/retry hiányában egy ilyen pillanatnyi hiba a login-flow awaitelt hívásán a böngésző alap socket-timeoutjáig "befagyasztotta" a belépést. Egy retry láthatatlanul elnyeli ezt; a timeout pedig a végtelen lógást gyors, egyértelmű hibára cseréli.

### Migráció
Nincs törő változás, nincs új konfiguráció. `0.9.0`-ról `pnpm update @vikingokft/auth-client@^0.10.0` (vagy a megfelelő package manager) és redeploy elég.

## [0.9.0] - 2026-05-26

### Hozzáadva
- **Auto-szinkronizáló callback URL-ek**. Az `autoRegisterApp` mostantól **nem csak akkor regisztrál**, ha az app még nem létezik — hanem akkor is **additívan PATCH-eli** a `callback_urls` listát, ha az app létezik, de a jelenlegi request callback URL-je még nem szerepel benne. Ez megoldja azt a gyakori esetet, amikor egy meglévő app új domain alias-t kap (pl. `*.vercel.app` mellé `*.vikingoapp.hu`) — eddig manuálisan kellett az admin UI-on hozzáadni, most az első request automatikusan beregisztrálja.
- **`autoRegisterApp` return shape** kibővítve: `{ alreadyRegistered, callbackAdded }` (eddig csak `alreadyRegistered`). A `callbackAdded` jelzi, hogy a hívás során új URL került a listára (akár új app POST-tal, akár létező app PATCH-csal).

### Változott
- **A middleware az aktuális request origin-jét regisztrálja**, nem a `VERCEL_PROJECT_PRODUCTION_URL`-t. Korábban a v0.8.0-s viselkedés mindig a Vercel által adott prod hostnevet (`my-app.vercel.app`) használta — emiatt egy custom domain alias (pl. `app.vikingoapp.hu`) sosem került be a registry-be, és a `/authorize` `invalid_return_url`-rel utasította vissza. Mostantól minden host saját maga regisztrálja magát az első odairányuló request-tel, ami pontosan illeszkedik a `handleLogin` `originOf(req)` logikájához.
- **Per-callback-URL auto-register cache**. Az eddigi egyetlen modul-szintű promise helyett `Map<callbackUrl, Promise>` — így a worker élettartama alatt minden külön host pontosan egyszer regisztrálódik (alias-okhoz nem szükséges restart).
- A `VERCEL_ENV !== 'production'` guard változatlan: preview/development deploy-ok továbbra se írnak a registry-be.

### Biztonság
A változás nem nyit új támadási felületet. Az auto-register továbbra is a `VIKINGO_AUTH_REGISTRATION_TOKEN` Workspace-secret birtokában fut, és a `/authorize` flow Google Workspace SSO gate-je külső támadót nem enged sessiont szerezni — még egy rosszindulatúan regisztrált callback URL-en keresztül sem.

### Migráció
Nincs törő változás API szinten. Ha v0.8.0-ról frissítesz és már regisztrálva volt az app:
- Az eddig regisztrált `VERCEL_PROJECT_PRODUCTION_URL` URL benne marad — semmi nem törlődik
- Az alias-ok automatikusan PATCH-elődnek, ahogy az első request érkezik rajtuk
- Ha a Vercel prod URL-t NEM akarod a listán, manuálisan eltávolíthatod az admin UI-on

## [0.8.0] - 2026-04-25

### Hozzáadva
- **Auto-register az első request-en** (next + edge middleware). Ha a `VIKINGO_AUTH_REGISTRATION_TOKEN` env be van állítva, a middleware az induláskor ellenőrzi (`GET /register/:appId`), hogy az app regisztrálva van-e a worker registry-jében. Ha nincs (404), POST-tal felveszi `app_id`, `callback_urls` és `allow_guest_invites: true` beállítással.
  - **Callback URL preferálva**: `process.env.VERCEL_PROJECT_PRODUCTION_URL` (kanonikus production domain); fallback a request origin-jére.
  - **Csak production environmentben** próbálkozik (`VERCEL_ENV === 'production'` vagy `VERCEL_ENV` nincs beállítva). Preview/development deploy-ok nem írnak be a registry-be.
  - **Lazy + cached**: modul-szintű `Promise<void>` cache, így worker-élettartamonként egyszer fut. Hiba esetén a következő request újrapróbálja (transient network gondoknál öngyógyul).
  - **Fire-and-forget**: a request-feldolgozást nem blokkolja, hiba esetén csak `console.error`.
- **`autoRegisterApp(config, callbackUrl, registrationToken)`** — új public függvény a `core/api`-ból. Idempotens, manuális hívásra is jó (pl. CI deploy script-ben).

### Migráció

Nincs törő változás. Ha azt szeretnéd, hogy az app deploy után automatikusan regisztrálódjon a worker registry-jébe:

1. Adj egy `VIKINGO_AUTH_REGISTRATION_TOKEN` env var-t a Vercel projekt vagy team szintjén (értéke a worker `REGISTRATION_TOKEN` secretje).
2. Új deploy után az első kérés automatikusan regisztrálja az app-ot.
3. A token utána el is távolítható az env-ből, ha akarod (a /register csak akkor fut, ha még nincs regisztrált entry).

Ha nem állítod be a env var-t, a viselkedés változatlan (kézi `/register` curl, vagy admin UI form).

## [0.7.0] - 2026-04-25

### Hozzáadva
- **Vendég session revocation**. Az auth-server admin UI-ról egy beváltott meghívó "Visszavonás" gombja most ténylegesen kirúgja a vendéget — az auth-server egy `guest_revoked` KV rekordot ír, és a `/sync` endpoint vendég sub-ra ezt nézi. Ha a JWT `iat` <= `revokedAt`, a `/sync` `status=deleted`-et ad vissza, és a middleware kirúgja a sessiont. Worst-case latency = sync interval (default 5 perc).
- **`syncUserStatus(config, sub, iat?)`** — új opcionális `iat` paraméter. A middleware-ek automatikusan átadják a session `iat`-ját.

### Változott
- **A `/sync` hívást vendég session-re is meghívjuk** (előzőleg skip-eltük). A worker az `iat`-ot összehasonlítja a revocation timestamppal — re-invite után a friss JWT `iat`-ja későbbi mint a régi revocation, így nem érintett.

### Migráció

Nincs törő változás. Frissítés: `npm update @vikingokft/auth-client`. Az új revocation funkció automatikusan él, ha az auth-server is `0.5.0+` verzión van (a v0.5.0+ `/sync` endpoint kezeli a vendég `iat`-ot). Régebbi auth-server az `iat` mezőt egyszerűen ignorálja, így biztonságos a frissítés.

## [0.6.0] - 2026-04-25

### Hozzáadva
- **Guest invite flow támogatás** (next + edge middleware). Az auth-server `/invite/redeem` endpoint-ja most átirányít a kliens `/auth/invite-callback` path-jára, amit ez a verzió kezel:
  - Új middleware path: `inviteCallbackPath` config opció (default `/auth/invite-callback`).
  - A handler **NEM** kéri a `vikingo_auth_state` CSRF cookie-t (a vendég soha nem volt korábban az app-on), helyette a JWT `guest: true` claim-jét validálja.
  - **Biztonsági gate**: ha a kicserélt JWT nem `guest: true` (pl. valaki normál Workspace auth code-ot küld erre az endpoint-ra), silent reject + `/auth/login` redirect. Így ez az endpoint nem használható CSRF bypass-ra normál user flow-ra.
- **`Session.guest` és `Session.invitedBy` mezők**: a kliens code-ban most már `session.guest === true` ellenőrzéssel megkülönböztethető a vendég és a Workspace user.
- **Guest session-ök NEM mennek át a `/sync` periodikus check-en**. A Workspace Admin SDK nem ismeri a `guest:<email>` formátumú sub-okat, ezért az ő lifecycle-jüket kizárólag a JWT `exp` szabályozza.

### Migráció

Nincs törő változás. Frissítés: `npm update @vikingokft/auth-client`. A meglévő middleware használat változatlanul működik. Ha vendég invite-okat akarsz fogadni, semmit nem kell konfigurálnod — a default `/auth/invite-callback` path automatikusan él.

## [0.5.3] - 2026-04-24

### Változott
- **Signed provenance visszakapcsolva** (`publishConfig.provenance: true`). A `vikingo-auth-client` repo public lett, az npm csomag oldalán mostantól látszik a "Built and signed on GitHub Actions" badge a sigstore transparency log linkjével. Supply chain tamper-evidence.

## [0.5.2] - 2026-04-24

### Változott
- **Publish: npm Trusted Publishing (OIDC)**. A `publish.yml` workflow GitHub Actions OIDC tokennel auth-ol npm-re — nincs `NPM_TOKEN` secret, nincs token rotáció, nincs lejárat. Az npm csomag oldalán `vikingokft/vikingo-auth-client` repo + `publish.yml` workflow van Trusted Publisher-ként regisztrálva.

## [0.5.1] - 2026-04-24

### Változott (BREAKING disztribúciós oldalon)
- **Registry váltás**: GitHub Packages (`npm.pkg.github.com`) → **public npmjs.com** (`registry.npmjs.org`, `access: public`). A csomag most már auth nélkül pull-olható bárhonnan — sem `.npmrc`, sem `NODE_AUTH_TOKEN` nem kell consumer oldalon.
- A GitHub Packages-en a `0.5.0` az utolsó verzió, ott nem frissül tovább.

### Migráció fogyasztóknak
- Töröld a `.npmrc`-t (ha csak a `@vikingokft` scope-hoz volt), vagy vedd ki belőle a `@vikingokft:registry=...` és `//npm.pkg.github.com/:_authToken=...` sorokat.
- Vercel-en a team-level `NODE_AUTH_TOKEN` env eltávolítható, ha már nincs GitHub Packages-ről pulled csomag.

## [0.5.0] - 2026-04-24

### Hozzáadva
- **CSRF state validation a kliens middleware-ben** (next + edge): a `/auth/login` egy random nonce-ot tesz egy 10 perc TTL-es `vikingo_auth_state` httpOnly cookie-ba és a callback URL `cs` paraméterébe. A `/auth/callback` verifikálja, hogy a query `cs` egyezik a cookie-val. Megakadályozza a login-CSRF támadást.
- **`failClosedOnSyncError` config opció** (default `false`): ha `true`, az auth-server `/sync` hibája esetén a request blokkolódik (login redirect) ahelyett, hogy átmenne. Magasabb biztonság, de keményebb dependency a szerver uptime-jára.
- **30 vitest unit teszt** a config, session pack/unpack, és api endpoint hívásokra. CI futtat minden push-ra.

### Belső
- HKDF info string komment: jövőbeli verziózás magyarázat
- Config object új mezővel egészült ki (visszafelé kompat)

## [0.4.1] - 2026-04-24

### Javítva
- **CLI**: a `runLocalCallback` mostantól 5 perces timeout-ot tart. Korábban végtelen ideig várt, ha a user nem fejezte be a Google login-t.
- **CLI**: ha a `/sync` válasza `suspended` vagy `deleted`, a `requireSSO` clear hibaüzenettel kilép. Korábban újra Google login-ra próbált menni, ami szintén meghiúsult volna.

### Eltávolítva
- Holt `base64url` re-export a `core/session.ts`-ben.

### Doc
- HKDF info string komment hozzáadva (verziózás magyarázata).

## [0.4.0] - 2026-04-24

### Változott (BREAKING csak akkor, ha korábban kötelezőként kezelted a clientSecret-et — API kompatibilis marad)
- **Public client model**: a `clientSecret` teljesen opcionálissá vált. A szerver már nem kötelezően validálja. A biztonsági rétegek továbbra is: Workspace SSO, regisztrált callback URLs, single-use 120s TTL auth code, rate limiting.
- **Session key**: ha nincs `clientSecret` sem `sessionSecret`, a session cookie aláíró kulcsa az `appId`-ből deriválódik (HKDF-SHA256). Determinisztikus per app.

### Hozzáadva
- **Zero-env-var Vercel setup**: új app bekötésekor **semmilyen** env var beállítás nem szükséges Vercel-en per project. Csak a team-level `NODE_AUTH_TOKEN` kell a build-idejű csomag telepítéshez.

### Frissíthető megjegyzés
A `VIKINGO_AUTH_CLIENT_SECRET` env var továbbra is támogatott — ha be van állítva, a csomag elküldi a szervernek mint extra auth layer. Ezt a régi appok megtarthatják, újak nem kell beállítsák.

## [0.3.1] - 2026-04-24

### Javítva
- **Lazy config resolution**: a middleware most a kérés pillanatában resolválja a configot, nem modul betöltéskor. Ez megoldja a `MIDDLEWARE_INVOCATION_FAILED` hibát edge runtime-okban, ahol bizonyos rendszer env változók (`VERCEL_GIT_REPO_SLUG`) csak futásidőben elérhetőek.
- **`appIdFromVercelUrl()` fallback**: ha sem `VIKINGO_AUTH_APP_ID`, sem `VERCEL_GIT_REPO_SLUG` nincs elérhető, a csomag megpróbálja kinyerni az app_id-t a `VERCEL_PROJECT_PRODUCTION_URL` vagy `VERCEL_URL` subdomain részéből.

## [0.3.0] - 2026-04-24

### Hozzáadva
- **`appId` auto-detect**: ha nem adod meg explicit módon, a csomag a `VIKINGO_AUTH_APP_ID` env-ből, majd a Vercel által automatikusan injektált `VERCEL_GIT_REPO_SLUG`-ből veszi. Vercel appoknál **nem kell beállítani** az `VIKINGO_AUTH_APP_ID` env változót.
- **Session-signing key derivation**: ha nincs `sessionSecret` megadva, a session cookie aláírása HKDF-SHA256-tal deriválódik a `clientSecret`-ből. Gyakorlatilag **nem kell beállítani** a `VIKINGO_AUTH_SESSION_SECRET` env változót.
- **`clientSecret` is opcionális** a konfig objektumban: ha `VIKINGO_AUTH_CLIENT_SECRET` env változó be van állítva, a csomag onnan olvassa.

### Változott
- **Per-app Vercel env**: korábban 4 env var kellett (`VIKINGO_AUTH_APP_ID`, `VIKINGO_AUTH_CLIENT_SECRET`, `VIKINGO_AUTH_SESSION_SECRET`, `NODE_AUTH_TOKEN`). Most csak **1 kötelező**: `VIKINGO_AUTH_CLIENT_SECRET`. A `NODE_AUTH_TOKEN`-t Vercel Team-level shared env-ként állítsd be egyszer.

### Visszafelé kompatibilis
A régi env változók (`VIKINGO_AUTH_APP_ID`, `VIKINGO_AUTH_SESSION_SECRET`) **továbbra is működnek**, ha explicit be vannak állítva. Csak mostantól opcionálisak.

## [0.2.0] - 2026-04-24

### Hozzáadva
- `@vikingokft/auth-client/edge` — framework-független edge middleware standard Web API `Request`/`Response` használatával. Next.js nélküli Vercel projektek és bármely edge runtime támogatása.
- `getSessionFromRequest()` helper az edge exportban — session kiolvasás bármely `Request`-ből.

## [0.1.0] - 2026-04-24

### Hozzáadva
- `@vikingokft/auth-client/next` — Next.js middleware a teljes route védéshez, session cookie kezelés
- `@vikingokft/auth-client/cli` — Node CLI-khez `requireSSO` helper localhost OAuth callback flow-val, token cache ~/.vikingo/
- `@vikingokft/auth-client` (core) — alacsony szintű API: `verifyAuthJwt`, `exchangeCodeForToken`, `syncUserStatus`, `packSession`/`unpackSession`
- Server Component helperek: `getUser`, `requireUser`, `getUserFromHeaders`
- JWT verifikáció a vikingoauth.hu/jwks.json remote JWKS-sel
- HS256 signed session cookie saját sessionSecret-tel
- Periodikus `/sync` hívás a middleware-ben (300s alapértelmezetten) → suspended/deleted userek automatikus kitiltása

### Technológiák
- TypeScript, ESM-only
- [jose](https://github.com/panva/jose) JWT library
- Peer dependency: `next >= 14`
- Node 20+

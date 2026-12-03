# Local dev against LIVE canister data

Run the UI on your machine (`http://localhost:3000`) while every read/write goes to the
**production** `fusion-app-backend` canister on mainnet. No local replica, no `dfx`, no
MockIC — ideal for a full rebrand where you need real content, real layouts and real data
volumes.

## TL;DR

```bash
cd src/fusion-app-frontend
npm start          # → http://localhost:3000
```

That is all. Local dev already resolves to live mainnet data (settings below are the
explicit, documented version of that default). Look for this line in the browser console:

```
[Fusion] Data source: live → mainnet e7x5d-vaaaa-aaaab-af7bq-cai (override: localStorage['fusion-data-source'])
```

## How the data source is chosen

Order of precedence, all implemented in `src/config.js` + `src/utils/database.js`:

1. `localStorage['fusion-data-source']` = `live` | `test` (set by the loadscreen toggle,
   `setDataSource()`). **Wins over everything** — clear it if you are unexpectedly seeing
   fixtures.
2. `VITE_USE_TEST_DATA=true` → fixtures.
3. `config.testData` in `src/config.js` → `false` (live) today.

`src/fusion-app-frontend/.env.development` pins this profile for `npm start` only:

| Key | Value | Why |
| --- | --- | --- |
| `VITE_USE_TEST_DATA` | `false` | Live canister reads |
| `VITE_FUSION_BACKEND_CANISTER_ID` | `e7x5d-vaaaa-aaaab-af7bq-cai` | Production backend, immune to a stale `dfx generate` |
| `VITE_FUSION_RADAR_MAINNET_CANISTER_ID` | `yp25q-maaaa-aaaab-agz4a-cai` | Production radar |
| `VITE_FUSION_LOG_IC_AUTH` | `true` | Failed IC calls are logged instead of looking like “no permission” |

`.env.development` is **only** loaded by the dev server: `npm run build` uses mode
`production`, so deployed output is unchanged.

Hosts: anonymous reads use `https://icp-api.io`; `fetchRootKey` is skipped (mainnet
certificates are valid). You do **not** need a running replica.

## What is live vs. what is still local

| Layer | Local dev |
| --- | --- |
| Canister reads (programs, artists, journal, videos, community) | **live mainnet** |
| Canister writes (Studio edits, applications, profile saves) | **live mainnet** — real consequences |
| Internet Identity | `https://identity.ic0.app` (production II) |
| Bundle, CSS, images, routing | local Vite, hot-reloaded |
| Integration API (email, uploads/R2, Stripe, PayPal) | the deployed service in `VITE_INTEGRATION_API_URL` — real emails/uploads/payments |
| PostHog + Meta Pixel | **disabled on localhost** (see below) |

## Analytics are off on localhost

Because local dev reads live data, a dev session looks exactly like a real visitor.
`src/utils/trackingEnvironment.js` disables PostHog (`src/main.js`) and Meta Pixel
(`src/utils/metaPixelBootstrap.js`) whenever the host is `localhost`, `127.0.0.1`,
`0.0.0.0`, `[::1]` or `*.localhost`.

To test tracking locally, set in `src/fusion-app-frontend/.env.local` (gitignored):

```
VITE_PUBLIC_TRACKING_ALLOW_LOCAL=true
```

Production hosts are unaffected.

## Logging in locally (two options)

With `config.devMode === false`, the local session talks to production II, but II derives
the principal **from the origin** — `http://localhost:3000` is not
`https://fusionart.world`, so you get a *different* principal than your production
account. Public browsing works; Studio / member-only screens will say you are not staff.

**Option A — grant the localhost principal (quick, no deploy).**

1. Open `npm start` locally, log in with Internet Identity.
2. Copy the principal shown by the app (header / Studio account).
3. In the deployed Studio → Users & roles, add that principal as staff.
4. Reload the local session. It works until you clear cookies/use another browser profile.

Trade-off: an extra staff principal exists in production. Remove it when the rebrand is done.

**Option B — derivation origin (same principal as production, needs one deploy).**

1. Add your dev origins to `src/fusion-app-frontend/public/.well-known/ii-alternative-origins`:

   ```json
   {"alternativeOrigins":["https://fusionart.world","https://www.fusionart.world","http://localhost:3000","http://127.0.0.1:3000"]}
   ```

2. Uncomment `VITE_INTERNET_IDENTITY_DERIVATION_ORIGIN=https://ekqmo-uiaaa-aaaab-af7ca-cai.icp0.io`
   in `src/fusion-app-frontend/.env.development`.
3. Deploy the frontend (the file is served by the asset canister, so the change must be live
   before II will accept the local origin).
4. Log in locally — same principal as `https://fusionart.world`.

Trade-off: the list is public and permanent until you remove the entries; any page served
from `http://localhost:3000` in that browser could request the production principal.
Remove the localhost entries after the rebrand.

## Safety notes for rebrand work

- Writes hit production immediately. There is no undo; use Studio carefully (deleting a
  program/artist is a real delete).
- Uploads go to the production R2 bucket and emails are really sent.
- Payments: Stripe/PayPal run against the configured integration API — do not complete
  checkout flows locally unless intentional.
- `npm test` / `npm run build` are unrelated to this profile (they do not need mainnet),
  but they **do** run `dfx generate` via `prebuild`.

## Troubleshooting

**`Error: EACCES: permission denied, unlink 'node_modules/.vite/deps/…'` on `npm start`.**
The dep cache was created by a root-owned install/build. Either take ownership back once:

```bash
sudo chown -R "$(whoami)" node_modules/.vite
```

or point Vite's cache elsewhere for this run:

```bash
VITE_CACHE_DIR=/tmp/fusion-vite-cache npm start
```

**`npm start` shows fixtures.** `localStorage['fusion-data-source']` is set to `test`
(loadscreen toggle). Run `localStorage.removeItem('fusion-data-source')` and reload.

**Nothing loads / calls hang.** Check the console for the mainnet canister id; the backend
must be reachable from the browser (`https://icp-api.io`, CORS is open). VPNs or
content blockers that intercept `icp-api.io` will break every read.

**402 / 401 / “not authorized” from Studio.** You are logged in as the *localhost*
principal, which is not staff — see “Logging in locally” above.

## Why `config.devMode` stays `false`

`src/config.js` → `devMode: false` is what makes authenticated calls, the Internet Identity
provider and `fetchRootKey` resolve to **mainnet**. Setting it to `true` (as older docs
suggest for local work) flips `createAuthenticatedICActor` to the local replica and swaps II
to the local `internet_identity_frontend`, which breaks live-data writes. Keep it `false`
while rebranding; use `VITE_FUSION_LOG_IC_AUTH=true` (already set) for extra IC logging.

## Back to fixtures, or stop entirely

- Loadscreen toggle → **test data**, or in the console:
  `localStorage.setItem('fusion-data-source','test')` + reload.
- Back to live: `localStorage.removeItem('fusion-data-source')` + reload.
- Nothing to uninstall: the profile is a committed `.env.development` file — delete it to
  return to the previous implicit behavior (`config.devMode`/`config.testData` only).

## Verifying it is really live

1. `npm start` → console shows `Data source: live → mainnet e7x5d-…`.
2. Open `/programs` — content matches `https://fusionart.world/programs`.
3. Edit a string in a component: it hot-reloads, content is unchanged (data comes from mainnet).
4. PostHog Live events stay silent while you click around.

# Local setup audit — Wisata Riau

Audit performed before any database change. Everything below was read from the repository or the installed packages. `.env` values were never printed, and no `.env*` file exists in the repository.

## A. Versions (verified)

| Item | Version | Source |
|---|---|---|
| Node.js | `24.15.0` pinned. Payload requires Node `>=24.15.0` (its `engines` field); Next.js alone needs `>=20.9.0`. Use Node 24.15.0 or newer. | `.mise.toml`, `package.json` `engines` |
| pnpm | `10.34.3` pinned; `^9 \|\| ^10` required | `.mise.toml`, `package.json` |
| Next.js | `16.4.0` (Turbopack) | `package.json` |
| Payload CMS | `4.0.0-beta.3` (all `@payloadcms/*` packages) | `package.json` |
| `@payloadcms/figma` | `1.0.0-beta.1` | `package.json` |
| Database adapter | **None installed.** The adapter is created inside `@payloadcms/figma` (`dist/db-content-api`) | `node_modules/@payloadcms` |
| React / sharp | 19.2.1 / ^0.35.4 | `package.json` |

## B. How the app works today

- **Database:** `src/payload.config.ts` calls `buildFigmaConfig()`. It builds a `contentAPIAdapter` that talks over HTTPS to the Figma Content API (`FIGMA_CONTENT_API_URL`). Only Figma-hosted environments have a database. There is no connection string and no local file. `DATABASE_URI` is not used by this path.
- **Admin authentication:** `@payloadcms/figma` always registers `oAuth2Plugin` (Figma OAuth). That plugin disables Payload's local email/password strategy by default (`oauth/index.js`). `buildFigmaConfig` does not pass `disableLocalStrategy: false`. Result: the Admin login is "Log in with Figma" only, and it needs the internet. `Admins` has `auth: true` and `create: () => false`.
- **Uploads:** `buildFigmaConfig` wraps every upload collection in `cloudStoragePlugin` with `contentApiStorageAdapter` and `disableLocalStorage: true`. Files go to Figma storage using signed PUT URLs. This is why uploads arrive as `uploadReference` (see `SPRINT3.md`).
- **Public data:** server components call `src/lib/tourism.ts`, which uses `getPayload()` (Local API), wrapped in `unstable_cache` with tag `tourism`. Reads go through the db adapter, so they need the network today.
- **Image delivery:** `figma-image-loader.ts` is a pure string transform. It adds `?w=&q=` to `/api/<collection>/file/...` URLs, so it needs no network.

## C. Internet / managed-service dependencies

| Dependency | Where | Offline impact |
|---|---|---|
| Figma Content API (database) | `@payloadcms/figma` `db-content-api` | Total: no public data, no admin |
| Figma OAuth login | `oauth/*` | Admin login impossible |
| Figma storage (uploads and files) | `storage-content-api` | Upload and media serving fail |
| Env `FIGMA_EID`, `FIGMA_CONTENT_API_CONTENT_SYSTEM_ID`, `FIGMA_CONTENT_API_URL`, `FIGMA_CONTENT_API_ACCESS_KEY` / token store, `PAYLOAD_SECRET` | `plugin/build-config.js` | `buildFigmaConfig` **throws at startup** without them |
| Google Fonts `@import` | `src/app/(frontend)/styles.css` line 1 | Falls back to system fonts: the design degrades but the pages work |
| Google Analytics | `layout.tsx` | Not configured in `.figma/make/site.json`; no effect |

## D. Can the frontend start locally without managed credentials?

No. `buildFigmaConfig` throws "Environment ID could not be resolved" / "Content System ID could not be resolved" before Payload initialises. Every public page reads Payload, so the whole site depends on that config. (Read from `plugin/build-config.js`. The failure was not run live.)

## E. Compatible databases (verified against the npm registry)

- `@payloadcms/db-sqlite@4.0.0-beta.3` exists. It needs `payload@4.0.0-beta.3` and uses `@libsql/client` and drizzle. It is file-based, needs no server and works offline.
- `@payloadcms/db-postgres@4.0.0-beta.3` exists. It needs a locally installed PostgreSQL server.
- `@payloadcms/db-mysql`: **not published** (registry 404). MySQL and MySQL Workbench cannot be used with this Payload version.
- Local disk uploads are built into Payload (`upload.staticDir`). They apply once `figma.storage: false` removes the cloud-storage wrapper. No extra package is needed.
- `buildFigmaConfig` has two escape hatches: `figma.useContentSystem: false` (uses `config.db`) and `figma.storage: false`. It still forces the OAuth plugin, which blocks local passwords. It also still requires `FIGMA_EID` and a content-system id. So local password auth requires building the local config with Payload's `buildConfig` directly.

## F. What fails if the network drops (today, managed mode)

Everything dynamic: public pages, catalog API, admin, uploads. Only the static shell renders. Google Fonts falls back.

## Known limitations

- There is no way to migrate data from the managed database with the app alone. The current data can be exported read-only with the Payload CLI in the Make sandbox (done in Phase 5) and re-imported locally.
- Managed deployment must stay untouched: the `.figma/make/*` scripts use the managed path.
- The sandbox runs Linux. Windows commands cannot be executed here.
- `src/app/(payload)/admin/importMap.js` is generated. The managed config references `@payloadcms/figma/client` components; local mode doesn't use them.

## Recommended plan

1. Add `@payloadcms/db-sqlite` (exact `4.0.0-beta.3`).
2. Split `src/payload.config.ts`: shared collections and globals stay as they are. With `WISATA_LOCAL_MODE=true` use `buildConfig` with SQLite, local disk uploads and the local password strategy. Otherwise keep `buildFigmaConfig` byte-for-byte equivalent.
3. Add Windows-safe launcher `scripts/local.mjs` (no `NODE_OPTIONS=` shell syntax) and `local:*` scripts. Existing scripts are unchanged.
4. Remove the runtime Google Fonts dependency only in local mode, via a documented fallback (don't alter the design).
5. Local admin bootstrap via an explicit script. No default password in the repo.
6. Seed from a read-only export of the existing data, idempotent by slug.
7. Verify with tests, then restart persistence and an offline run.

## Implementation outcome (added after the work)

The plan above was carried out. Verified results are in `OFFLINE_PRESENTATION_CHECKLIST.md`; setup is in `LOCAL_SETUP_GUIDE.md`; the real schema is in `DATABASE_SCHEMA.md`.

- Engine: SQLite (`@payloadcms/db-sqlite@4.0.0-beta.3`). MySQL is not possible (no adapter), so no MySQL tool applies.
- Local mode is selected by `WISATA_LOCAL_MODE=true`; without it the managed `buildFigmaConfig` path is used unchanged (`figma make verify-deploy` passes).
- Findings during testing: `NODE_ENV=development` inherited from some shells broke `next build` (the launcher now sets `NODE_ENV` per command); a `.env.local` in the project switches *every* start script to local mode, including a running managed dev server after reload; tests and the browser script assumed string document IDs and the managed Figma-only login, and were made ID-type and login-mode neutral without weakening them.
- Fonts: `public/fonts` holds local copies of DM Sans and Playfair Display; the Google import is kept for the managed site.
- Not done: Windows execution, Admin first-user registration screen, MySQL.

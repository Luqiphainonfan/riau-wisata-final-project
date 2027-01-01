# Wisata Riau — verification report (Admin authentication, CRUD, dashboard, filters)

Supersedes the earlier partial report, whose BLOCKED items all stemmed from having
no real signed-in Admin session. This run used Payload's **native email/password
strategy** (local SQLite mode) with real accounts, a real database and Chromium.

## What runs where

- **Local/native mode** (`WISATA_LOCAL_MODE=true`, or automatically when `FIGMA_EID`
  is unset, see `.figma/make/dev`): Payload `admins` collection with email/password,
  SQLite, files on disk. All evidence below comes from this mode.
- **Managed Figma mode** (`FIGMA_EID` present): `@payloadcms/figma` forces Figma OAuth
  and disables the local strategy. That is platform behaviour, not changeable from this
  repository, so independent password login does **not** exist there. Managed mode could
  not be run in this sandbox (no `FIGMA_EID`); shared collection changes are therefore
  IMPLEMENTED, NOT VERIFIED there.

## Changes in this run

| File | Change |
| --- | --- |
| `src/payload.config.ts` (local mode only) | Admin login lockout (5 attempts / 10 min), 2 h tokens, cookie options (`ADMIN_COOKIE_SECURE=true` for HTTPS); blocks web-based first-admin registration (accounts only via `pnpm local:admin`); refuses deleting your own or the last admin; UI logout now **revokes the server-side session** (previously only the cookie was cleared); logins serialised |
| `src/lib/login-lock.ts` | Fixes a race where simultaneous logins by one admin left only one valid session |
| `src/collections/Destinations.ts`, `src/lib/validate-relation.ts` | Name `maxLength` was silently bypassed by a custom validator (161-char name saved); unknown region/category/image/activity ids returned HTTP 500, now 400 with a field message; website length cap |
| `src/lib/validate-image.ts` | Filename extension must match the real image format |
| `src/lib/destinations.ts`, `src/components/Catalog.tsx`, `src/lib/tourism.ts` | Numeric-id type errors fixed (`tsc` was failing before this run) |
| `src/components/tourism-admin.css` | Dashboard stat label/number spacing |
| `.figma/make/dev` | Preview signing secret persists in git-ignored `data/.local-secret` so sessions survive restarts |
| `tests/admin-auth.test.mjs`, `admin-crud.test.mjs`, `dashboard.test.mjs`, `admin-browser.mjs`, `catalog-filters.mjs` | New suites (below) |

## Checklist and executed evidence

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Functional Admin login page (email + password) | PASS | `/admin/login`; browser at 1440/768/375: form renders, no Figma-only login, empty submit shows "Please enter a valid email address." / "This field is required." (`admin-browser.mjs`) |
| 2 | Authenticates real admin accounts | PASS | `POST /api/admins/login` 200 + HttpOnly, SameSite=Lax cookie; UI login reaches dashboard; accounts created only with `pnpm local:admin` (`admin-auth.test.mjs` 2) |
| 3 | Uses Payload's own auth | PASS | No parallel auth system; only config/hook additions to the `admins` collection |
| 4 | Dashboard, destination ops, uploads protected server-side | PASS | Anonymous `/admin`, `/admin/collections/*` redirect to login with no widget content; POST/PATCH/DELETE destinations, regions, categories, activities, posts, media, home global, GraphQL mutation all 401/403 with unchanged record counts (`admin-auth.test.mjs` 3-5, `admin-crud.test.mjs` 5) |
| 5 | Only admins create/edit/delete destinations | PASS | Admin session can; anonymous and forged JWT cannot; no other auth collection exists |
| 6 | Visitors/unauthenticated blocked | PASS | as above, plus admin list and `/api/admins` create/first-register refused |
| 7 | Logout invalidates the session | PASS | API logout and **UI Log out** (1440/768/375): cookie cleared and the old token/cookie returns `user: null`. This run **found and fixed** UI logout leaving the session valid |
| 8 | Input validation, safe invalid credentials | PASS | Wrong/unknown account give identical 401 message, no cookie; malformed/NoSQL-style bodies 400/401; 5 bad attempts lock the account even for the right password (`admin-auth.test.mjs` 1, 9) |
| 9 | Public site works without login | PASS | `/`, `/destinations`, `/things-to-do`, public APIs 200 anonymously |
| 10 | First-admin takeover on empty DB | PASS | On a fresh database (`initialized:false`) anonymous `/api/admins/first-register` returns 403 and creates nothing (production server, port 3100) |
| 11 | Simultaneous logins | PASS | 10 concurrent logins give 10 valid sessions (was 1); failed login does not block the next |
| 12 | Create / read / edit / persist destination | PASS | `admin-crud.test.mjs` 2 and UI flow in `admin-browser.mjs` at 3 widths: values persist after reload, public API/detail page/catalog search reflect create, edit and rename |
| 13 | Upload valid image, replace image | PASS | JPEG/PNG/WebP upload, served with correct type; replace keeps old media until explicitly deleted; deleting in-use media refused; unused media delete removes the file (404 afterwards) |
| 14 | Invalid input rejected | PASS | 15 invalid payloads (blank/short/long name, missing fields, unknown ids, script/malformed URL, out-of-range coordinates) all 400, nothing stored. Two real defects fixed (see above) |
| 15 | Invalid/oversized uploads rejected | PASS | text-as-.jpg, PDF, SVG, GIF, PNG-bytes-named-.jpg, truncated PNG, empty file, >5 MB PNG, missing alt: 400/413, no media stored; same in the browser drawer |
| 16 | Delete after confirmation, safe cleanup | PASS | UI: Cancel keeps, Confirm deletes, public page gone; media is kept (shared library); referenced regions/categories cannot be deleted |
| 17 | Dashboard equals database | PASS | Totals, 10 regions, 4 categories compared to independent REST counts at 3 widths and over HTTP; moves by exactly +1 / -1 on create / delete; sums equal the destination total |
| 18 | Dashboard missing/empty values | PASS (unit only) | `tourism-statistics.test.mjs`. In local SQLite mode required relations are `NOT NULL`, so missing values cannot exist live (an injected NULL was rejected by the database); the "Unassigned" row can only arise in a legacy managed database |
| 19 | Sample data identified | PASS | `data/` is seeded from `seed/data.json`: 41 destinations, 40 carry the "Sample editorial content, not official tourism information" note; **"ThemePark Asia Farm Hayday" has no note** (imported record); no hours/fees/contacts exist. Development data only: review before publishing |
| 20 | Filters: none, region, category, combined, reset, empty, search | PASS | `catalog-filters.mjs`: all 40 region x category pairs through the real selects at 1440 (16 at 768/375), card taxonomy equals DB, empty state ("Rokan Hulu" has 0) recovers, search + both filters, no-match search, deep link and reload restore filters |
| 21 | Pagination | PASS | 41 records over 4 pages (12/12/12/5), every record exactly once, Next disabled on last page (first time testable) |
| 22 | Detail pages | PASS | All 41 detail pages render their own name; edited and deleted records update immediately in dev **and production** |
| 23 | Responsive 1440/768/375 | PASS | Chromium: public catalog, filters, detail, login, dashboard, list, forms, upload drawer, image preview: no horizontal overflow, preview `naturalWidth > 0`; screenshots inspected for dashboard and edit form at 375 |
| 24 | Loading / error states | PASS | Catalog delayed-response loading, simulated 503 + retry (`browser-verification.mjs`); failed upload toasts and field errors (`admin-browser.mjs`) |
| 25 | Production build and production-mode behaviour | PASS | `pnpm local:build`; `next start` on a fresh DB: auth, CRUD, dashboard API suites and the 42-check browser suite all pass; post-edit freshness confirmed |
| 26 | Type check | PASS | `pnpm exec tsc --noEmit` clean (was failing) |
| 27 | Lint | BLOCKED | No lint script or config exists in the project |
| 28 | `figma make verify-deploy` | PASS | Succeeds (build runs in local config because `FIGMA_EID` is unset) |
| 29 | `figma make verify-deploy-preview` | BLOCKED | Platform script requires the managed Payload backend (`FIGMA_EID`), which is not provisioned |
| 30 | Managed-mode behaviour of the new collection validators | IMPLEMENTED, NOT VERIFIED | Needs `FIGMA_EID`; local-only auth hooks are not applied in managed mode |
| 31 | Windows execution | BLOCKED | Sandbox is Linux |

## Final executed totals (dev server unless stated)

- Unit: 12 pass. HTTP: 32 pass (`--test-concurrency=1`). Browser: 42 admin checks, 16 catalog groups, plus the earlier studio/catalog suite (all PASS). Production server: 8 + 8 + 3 HTTP tests (+ lockout) and 42 browser checks pass.
- Run suites **serially** (they share one database): `node --test --test-concurrency=1 tests/admin-auth.test.mjs tests/admin-crud.test.mjs tests/dashboard.test.mjs tests/sprint3-api.test.mjs`. In parallel mode two tests fail only because other files change record counts mid-test.
- Env for tests: `TEST_BASE_URL`, `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD` (and optionally `TEST_LOCKOUT_EMAIL/PASSWORD` for a disposable second admin); browser suites also need `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
- Unit tests: `node --experimental-strip-types --test tests/image-validation.test.mjs tests/tourism-statistics.test.mjs tests/destination-view.test.mjs`.

## Known limits

- Admin sessions live in the user row; logins are serialised inside one Node process, which is correct for the single-process SQLite deployment but not across multiple server instances.
- Login lockout is per account (an attacker can lock a known admin for 10 minutes).
- The sandbox preview database contains one **test administrator** (`admin@wisata-test.local`, random password kept only in the sandbox temp directory). Create your own with `pnpm local:admin`, then delete the test account in Admin → Admins (allowed once a second admin exists).

## Sprint 4, Task 1 — region/category filter verification

Traced `Catalog.tsx` → `GET /api/destinations?where[and][n][region|category|name]...&page&limit=12&sort=name` → Payload `destinations` query (public read access). Region and category options come from the `regions` / `categories` collections via `getCatalog()`; none are hardcoded. Region and category conditions are sent as separate `and` clauses (AND semantics).

Bugs found by probing URL parameters and fixed in `src/components/Catalog.tsx` only:

- `?region=abc` or `?category=abc` was sent to the API, which answered HTTP 500; the page showed an error banner while the header still said "41 destinations".
- `?region=99999` showed an empty result while the dropdown read "Semua Wilayah".
- `?page=999` showed "Page 999 of 4" with no cards.

Now URL ids are accepted only if they exist in the backend-provided options (invalid ones are dropped and the URL is cleaned; legacy `?location=<region name>` still works), and an out-of-range page moves to the last page. Verified in `tests/catalog-filters.mjs` (19 groups at 1440/768/375, all PASS) together with all 40 region x category pairs, single filters, reset, empty state, search, pagination and deep links; `tests/sprint3-api.test.mjs` 11/11; `tests/browser-verification.mjs` (loading, simulated 503, retry) PASS; `tsc` clean; `figma make verify-deploy` PASS.

Not changed (low severity): the backend `contains` search treats `%` and `_` as SQL wildcards, so searching for just `%` or `_` matches every destination. Payload offers no escaping option on this operator, and no destination name contains those characters.

## Sprint 4, Task 2 — location inputs on Admin destination forms

`address`, `latitude` and `longitude` already existed in `src/collections/Destinations.ts` and rendered on both the create and edit forms; no fields were added. Changes in that file only:

- Latitude/longitude: `step` 0.000001 (the inputs defaulted to step 1), placeholders, helper text (units, sign convention, "enter both"), and a custom `validate` with clear messages: "Latitude must be between -90 and 90 degrees (you entered 91).", "Longitude must be a decimal number, for example 101.4478.", "Enter a longitude too — latitude is set, and coordinates need both."
- Address: placeholder and helper text (limit stays 1000 characters).
- `beforeOperation` hook rejects raw text such as `"1.2.3"` / `"12abc"` / `"1e2"` that Payload would otherwise truncate with `parseFloat` (stored as 1.2 / 12 / 100) when sent through the REST API. Numeric strings such as `"-0.5333"` are still accepted.

Tests: `tests/destination-location.test.mjs` (API rules + real Admin create and edit forms at 1440px and 375px). Run with the other shared-database suites serially:
`node --test --test-concurrency=1 tests/destination-location.test.mjs tests/admin-auth.test.mjs tests/admin-crud.test.mjs tests/dashboard.test.mjs tests/sprint3-api.test.mjs`
(the account-lockout test skips unless its dedicated throwaway admin credentials are provided).

## Sprint 4, Task 3 — location data persistence

Data flow: Admin form (Payload `#field-address|latitude|longitude`) -> multipart `POST|PATCH /api/destinations[/id]` with `_payload` JSON (`address` string, `latitude`/`longitude` JSON numbers) -> `Destinations` field validation (`coordinate` validators + `beforeOperation` text guard) -> `destinations` table (existing columns) -> `afterChange` -> `invalidateTourism()` -> `getDestination()` / `getCatalog()` -> `destinationView()` -> `/destinations/[slug]` ("Plan your visit" list).

Defect fixed: `destinationView()` and the `Destination` view type dropped `latitude` / `longitude`, so the public layer could not reach saved coordinates (they were saved and returned by `/api/destinations` but never mapped). They are now mapped as `number | null` (0 kept as a real value) and shown as "Coordinates" on the detail page; `address` was already mapped.

Tests: `tests/destination-location.test.mjs` now also covers create -> fetch -> public list API -> public detail page -> update -> partial update -> 0,0 -> clear, anonymous POST/PATCH/DELETE rejection, and the actual request payload the Admin form sends on create and edit. `tests/catalog-filters.mjs` `snapshot()` now waits for hydration and the client fetch (the first paint is the server-rendered unfiltered list, which made URL-filter cases flaky).

Admin UI note (Payload behaviour, not changed): clicking Save while Payload's debounced form-state request is still in flight still rejects an invalid record (nothing is stored; a toast lists the fields) but can drop the inline per-field highlight. The tests wait for the form to settle first.

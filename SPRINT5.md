# Sprint 5 — destination information, multi-level administration, approval workflow, photography

## Authentication architecture (and its limit)
The Payload Admin panel accepts users of exactly one collection (`admin.user` = `admins`). In managed mode that collection is Figma SSO; in local mode it is email/password. Destination administrators therefore are **not** added to `admins`:

- **Main Administrator** = the existing `admins` user. Unchanged: same login, same lockout, full access.
- **Destination administrator** = new auth collection `destination-admins` (email/password, 5-attempt lockout, 2 h tokens, `access.admin = false` so it can never open `/admin`). Only the Main Administrator can create one (Admin panel → Administration → Destination administrators). There is no registration endpoint; `/api/destination-admins` create/delete/unlock are Main-Administrator-only.
- Destination administrators sign in at **`/manage/login`**. Their session is a separate `dest-session` cookie, so it never touches the CMS `payload-token` session. They work in `/manage` (restricted dashboard), not in `/admin`.
- Limitation: destination administrators do not get the Payload Admin UI; the same-origin portal replaces it. Password reset e-mail needs an e-mail adapter (none is configured), so the Main Administrator resets passwords in the Admin panel.

## Data model
New collections: `destination-admins`, `destination-submissions`, `submission-photos`.
- `destination-submissions`: `type` (create/update/delete), `status` (draft/pending/approved/rejected), `destination`, `submittedBy`, `proposed` (JSON, allow-listed fields), `baseSnapshot`/`baseUpdatedAt`, `deleteReason`, `reviewNote`, `reviewedBy/At`, `history[]` audit trail. A new destination exists only as a submission until approved, so there is no duplicate/unpublished destination record, and a pending edit never touches the published record.
- `submission-photos`: private upload collection (`Cache-Control: private, no-store`); copied into `media` on approval.
- `destinations`: unchanged fields reorganised into tabs (Basic information, Location details, Visitor information, Contact & website, Photography, Things to Do) with descriptions; new optional `gallery` array. `media`: new optional `credit`, `sourceUrl`.
- Schema is additive; existing rows are preserved. (`createdBy/updatedBy` relationship tables gained a `destination_admins_id` column.)

## Authorisation (server side)
- Published collections stay Main-Administrator-write-only. Destination administrators have **no** REST write access to destinations, media, regions, categories, activities, stories, posts, home, folders, tags (Folders/Tags previously allowed any signed-in user and are now locked).
- `destination-submissions`: read = own only; create/update/delete only through the server service (`req.context` flag that REST cannot set) and only on own records in editable states; a `beforeChange` hook enforces ownership, assignment, transitions (draft→pending, rejected→draft/pending, pending→draft), field validation, one open submission per destination, and the audit trail. Approval/rejection exists only in the review service reachable by an `admins` session; even the Main Administrator cannot PATCH `status` directly. Suspended accounts lose access immediately.
- Approval applies only the fields the administrator changed (vs. the snapshot), so concurrent approved edits are not overwritten; a failed review rolls the destination change back.
- Cross-site POSTs blocked (SameSite=Lax cookies + Origin check).

## Interfaces
- `/manage` dashboards (Main: totals, pending, drafts, administrators, recent submissions and activity, quick navigation; Destination: assigned/published/pending/rejected, quick actions), `/manage/submissions` approval queue with filters, submission page with word-level **Compare changes**, approve/reject with required reason and confirmation dialogs, history. Payload Admin dashboard widget and nav link updated.
- Public destination page: Overview, Location (address, coordinates, Google Maps directions, OpenStreetMap link, embedded map only when online), Visitor information with icons, Things to do, gallery, same-region destinations. Missing data shows “Information not available”; no coordinates → no map, nothing invented.

## Photography
`scripts/fetch-destination-photos.mjs` + `scripts/apply-destination-photos.ts` (idempotent; mirrored into `seed/data.json`, `seed/photography.json`, `seed/media`). Ten destinations received their own openly licensed Wikimedia Commons photograph (credit, licence and source stored on the media record and shown on the page). 16 destinations that had a generic “illustrative” image shared with unrelated places now have **no** photo and show a clearly marked “Photograph coming soon · placeholder”. No destination image is shared any more. Homepage hero/highlights and Things to Do group images still use the earlier illustrative images (not destinations; unchanged). Credits split out of 14 existing alt texts.

## Tests (run against the dev server)
`TEST_BASE_URL=… TEST_ADMIN_EMAIL=… TEST_ADMIN_PASSWORD=… node --test tests/sprint5-workflow.test.mjs` — 11 tests: anonymous access, no registration, generic login errors, suspension, no direct writes, ownership, validation (coordinates, URLs), pending edits invisible, self-approval impossible, rejection reason, resubmission, partial-field approval, new destination + private photo, deletion approval. All pass. Existing suites re-run: admin-auth 9/9, admin-crud 8/8, dashboard 3/3, sprint3-api 11/11, destination-location 7/7 (two assertions updated to the new wording), tourism-statistics, destination-view, image-validation. `tsc --noEmit` clean; `figma make verify-deploy` succeeded (public routes static/SSG; `/manage/*` are request-time because they are authenticated).

## Remaining issues / manual steps
- Not browser-tested: photo upload UI, approval dialogs (API paths are tested; pages were rendered and the login, dashboard and edit form viewed).
- Reading private photos for approval uses local disk (`staticDir`); in managed cloud storage mode this step needs a storage read added.
- 16 destinations still need real photographs (use the Admin panel or a destination administrator submission). Visitor information (address, coordinates, hours, fees) is still empty for most seeded destinations; nothing was fabricated.
- `/destinations/<missing>` returns HTTP 200 behind the loading shell (pre-existing).
- After a schema change in local dev, if Payload hangs on “Pulling schema”, restart the dev server; drizzle-kit may emit duplicate `CREATE INDEX` statements for SQLite `_rels` tables (it happened once and was repaired).
- Create the first destination administrator: Admin → Administration → Destination administrators → Create (name, email, password, assigned destinations), then share `/manage/login`.
- The 180 MB bundle issue from the previous sprint was not touched.

## Sprint 5.2 — Phase 1: destination save failure (root cause and fix)
**Root cause (reproduced in the Admin panel, with the failing request captured):** Payload's stock number input parses each keystroke with `parseFloat` and re-renders the number, so `-`, `0.` and `-0.` are erased while typing. A coordinate such as `-0.4321` ended up as `4321`; the `PATCH` then failed with HTTP 400 (“Latitude must be between -90 and 90”), and because Payload saves the whole document, **every other edit on that form (address, hours, fee, facilities, contact, website) was rejected with it**. Not a caching, CSRF, session or database problem: the same values saved correctly via the API.
**Fix:** `src/components/CoordinateField.tsx` (registered on `latitude`/`longitude`, import map regenerated) keeps the typed text, accepts a decimal comma, and reports invalid text through the field's own validation instead of dropping digits. The schema is unchanged.
**Verified:** Admin-panel save of address, coordinates, hours, facilities, contact and website returns 200; `node tests/persistence-restart.mjs edit` / `verify` / `restore` compares SQLite, the API and the public page before and after two application restarts (all agree).

## Sprint 5.2 — Phases 2–6
**Demo account (Phase 2):** `manager.muara@wisatariau.local` / `RiauManager123!`, real `destination-admins` record (hashed), assigned to Candi Muara Takus, provisioned by `local:init` and each local start (local mode only, idempotent, never overwrites). Sign-in is `/manage/login` (Payload Admin accepts only the Main Administrator collection). See LOCAL_SETUP_GUIDE.md.

**Regression suites (Phases 3–5), all run against the live app:** `main-admin-regression` (8), `demo-manager` (4), `approval-workflows` (4), `sprint5-workflow` (11), plus earlier suites. Bugs found and fixed: deleting a region/category/image failed with HTTP 500 when an old version snapshot referenced it (snapshots are now purged after the in-use check); in-use deletes now answer 409 with a message; repeated or concurrent approvals, submissions and withdrawals are serialised per submission/destination (`withLock`) with the status re-read inside the lock, plus a hook rule against two open "create" submissions with the same name — tests fire 4–6 parallel requests and assert exactly one success, one destination, one copied photograph and one revision. SQLite runs without transactions here, so multi-step changes use the lock plus compensation (rollback of the destination on a failed review). The lock is per process; across several server instances only the database-level checks (one open submission per destination, unique slug) apply.

**Offline (Phase 6):** source audit found no runtime remote dependency: fonts are bundled (`public/fonts`), analytics is gated off in local mode, site-settings custom scripts are now ignored in local mode, favicon/social assets are local, image URLs are `/api/media/file/...`, Payload uses its local avatar. One real offline break was fixed: the read-only submission JSON fields used Payload's Monaco editor, which downloads its code from a CDN; they now use a plain `JsonViewField`. `tests/no-external-runtime.test.mjs` checks that public, `/manage` and `/admin` pages and their stylesheets reference only this origin; a browser resource audit of a destination page and a submission page showed only same-origin requests (the Figma preview shell itself is not part of the app). Maps: coordinates and address are always shown as text; the embedded OpenStreetMap and Google directions are optional extras (the embed appears only when online).
Verified: `local:init` on an empty data folder (rebuilds 41 destinations, 25 unique photos + 16 placeholders, credits, admin and demo manager); `local:backup` then `local:restore` into a new folder, then `local:init` on it (counts identical, accounts work); `local:start` on port 3100 after a build (pages, `/manage/login`, `/admin/login`, demo login all OK); production build via `figma make verify-deploy`; uploads: `node tests/media-persistence.mjs upload|verify|replace|cleanup` (file on disk, DB, HTTP and page agree before and after an application restart; replacing removes the old file). `local:dev`, `local:seed`, `local:admin` unchanged. Not run: `pnpm local:build` itself (it would overwrite the `.next` folder the running dev server uses; the same `next build` ran through `verify-deploy`), and the Playwright offline script (Playwright is not installed here).

**Parity with the Figma-managed environment (documented differences):**
| Area | Local | Managed |
|---|---|---|
| Main Administrator sign-in | email/password (lockout, 2 h) | Figma SSO (platform-owned) |
| Destination administrators, approval workflow, access rules, dashboards | same code | same code |
| Database / media | SQLite file, `data/media` | Figma-managed database and storage |
| Private submission photographs | read from `data/media` and copied to Media on approval | **limitation:** approval reads the file from local disk; with cloud storage the step reports "could not be located" and needs a storage-adapter read |
| Demo manager account | auto-created | never created |
| Per-process lock | yes | one instance assumed; DB rules still apply |

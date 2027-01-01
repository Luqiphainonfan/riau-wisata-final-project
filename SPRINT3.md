# Sprint 3 — implementation and verification

## Existing implementation and migration

The pre-backend Vite project is preserved in Git commit `6d455c0`. It had a React 19 / TypeScript / Tailwind v4 editorial homepage and a Sprint 2 catalog, detail pages, demo login, dashboard and localStorage forms. It had no database, migrations, real sessions or upload storage.

Connecting the supported backend transitioned the scaffold to Next.js 16 + Payload 4 with Figma-managed database, authentication and file storage. The existing UI was ported rather than replaced. Homepage typography, CSS, navigation, map-marker interaction, accent themes, device preview and mockup/wireframe switch were retained. Fixed interface copy and map-marker positions remain presentational code; destinations, taxonomy, homepage highlight content and photography now live in Payload.

## Architecture and important files

- `src/components/Site.tsx`: migrated homepage and shared public shell.
- `src/components/Catalog.tsx`: debounced, cancellable API queries; search, region/category AND filters; URL persistence; pagination; loading/error/empty states.
- `src/components/DestinationViews.tsx`: existing destination cards and detail layout, adapted for Payload media.
- `src/lib/tourism.ts`: cached public reads; `findBySlug` is reused for detail lookup.
- `src/lib/destinations.ts`: shared document-to-presentation mapping.
- `src/collections/Destinations.ts`: destinations, regions, categories, public reads and administrator-only writes.
- `src/collections/Media.ts`: administrator-only uploads, JPEG/PNG/WebP restriction, 5 MB validation and protection against deleting referenced tourism images.
- `src/globals/Home.ts`: homepage photography and highlight cards.
- `src/components/TourismOverview.tsx`: protected Payload dashboard widget with database counts, including counts for every region and category.
- `src/hooks/invalidateTourism.ts`: public cache invalidation after content changes/deletion.
- `src/payload.config.ts`: collection/global and dashboard-widget registration.
- `tests/sprint3-api.test.mjs`: repeatable Node integration checks against a running instance.

## Database and data

New additive collections: `destinations`, `regions`, `categories`; new global: `home`. Existing Admins, Media, Folders, Tags and Posts are preserved. No local SQL database, DDL, manual migration command or connection string is required for this managed backend.

Destination fields preserve the previous name, slug, summary, description, address, opening hours, fee, facilities, contact and website. Location/category are now relationships. Images are Media upload relationships, with optional latitude/longitude and an information-disclosure note.

The Payload CLI created and independently read back:

- 6 sample destinations from the prior project.
- 7 regions already referenced by the prior site.
- 4 existing category labels: Culture, History, Nature, Recreation.
- 7 existing illustrative photos, ingested into managed Media storage.
- Homepage photography and 4 highlights.

These are sample editorial entries, not official verified travel data. Unverified visitor details remain blank. Browser-local records created in an earlier visitor's browser cannot be read from this workspace and were not silently imported or erased. There is no runtime localStorage data fallback.

## Admin routes and authentication constraint

Use the existing CMS at `/admin`. Its built-in destination list/forms are:

- `/admin/collections/destinations`
- `/admin/collections/destinations/create`
- `/admin/collections/destinations/:id`

Legacy `/admin/destinations`, `/admin/destinations/new` and edit URLs redirect to those canonical routes. The CMS supplies navigation, save/error feedback, upload previews, edit forms, deletion confirmation and logout. No public administrator registration was enabled.

**Important unmet requirement:** the managed Admin schema uses Figma identities and its login page says **Log in with Figma**. It does not expose password fields. This implementation preserves platform-owned Admin auth; it does **not** deliver a standalone email/password administrator login. Old demo credentials and client session flags are not used. Do not treat this as full Sprint 3 completion.

## APIs

Use Payload's existing REST routes, not duplicate app CRUD endpoints:

- `GET /api/destinations`: database-backed search, `where[and]` filters, pagination.
- `GET /api/destinations/:id`: public record reads.
- `POST /api/destinations`, `PATCH/DELETE /api/destinations/:id`: administrator-only mutations.
- `/api/regions`, `/api/categories`: public options, administrator-only changes.
- `/api/media`: managed upload/storage with administrator-only mutations.
- `/api/globals/home`: public homepage content, administrator-only updates.

Forms and APIs use Payload validation and authorization. Website URLs must use HTTP(S); coordinates have geographic bounds. Referenced regions/categories cannot be deleted until destinations are reassigned. Deleting a destination or selecting a replacement photo does not blindly delete shared media. Unreferenced images can be deliberately removed in Media; referenced tourism images cannot be deleted.

## Public content lifecycle

The production route table classified `/` and `/destinations` as static, and all six `/destinations/[slug]` pages as SSG. Reads are cached under the `tourism` tag. Content hooks expire that tag and invalidate the list, all detail pages, and current/previous slug paths on changes/deletion; Media and taxonomy changes invalidate dependent views too. Filter requests read the actual backend without relying on client-only filtering.

**Still unverified:** a unique CMS edit appearing in a fresh production request. The hooks are implemented, but no authorized browser session was available to prove the full write-to-production-cache path.

## Executed checks

- `figma make verify-bootstrap`: passed.
- `pnpm exec tsc --noEmit`: passed.
- `figma make verify-deploy`: passed; inspected the production route table.
- `git diff --check`: passed.
- `TEST_BASE_URL=http://127.0.0.1:3100 node --test tests/sprint3-api.test.mjs`: 2 tests passed (persisted filter results and anonymous-create denial).
- Payload CLI seed creation and independent read-back: passed for the records listed above.
- Invalid CLI submissions: missing required destination fields, `javascript:` website, latitude 100, and text-file image upload all rejected. Fresh reads confirmed destination count stayed at 6.
- Chromium/Playwright against the production build:
  - Public homepage, catalog and An-Nur detail: HTTP 200.
  - Desktop 1440, tablet 768, mobile 375: no document-width overflow on those public views; loaded images had nonzero natural dimensions.
  - Real backend filter totals: no filters 6; Pekanbaru 2; Nature 2; Pekanbaru + Nature 0; Pekanbaru + Culture 2.
  - Interactive region/category filtering, reset, name search and URL reload persistence: passed.
  - Homepage forest accent, wireframe and mobile studio controls: passed.
  - No browser `pageerror` events during that passing public suite.
  - Anonymous destination create/update/delete, taxonomy create and administrator registration: rejected.
  - Admin and destination-create page access without login redirected to Figma login.
  - Blank/malformed/unknown password-login attempts returned 403. This is not evidence of a working password login; the platform uses Figma auth.

The first interaction run against the local dev origin failed to hydrate while its HMR handshake was blocked. The same public interaction suite passed against the production server. A separate early test tried a theme swatch while CSS hid it at mobile width; rerunning the control check at desktop width passed. These failed attempts are not counted as passing checks.

## Verification still pending

- Authorized administrator login/logout and session invalidation.
- Signed-in dashboard rendering and counts checked through the Admin UI.
- Signed-in create/edit/delete, image replacement and cleanup through the Admin UI.
- Admin dashboard/forms at 1440, 768 and 375 pixels.
- Oversized/spoofed image rejection and duplicate-slug errors through the real Admin UI.
- Production post-edit cache freshness.
- Pagination UI on a dataset larger than 12 entries.

No review system or invented review statistics were added.

## Running

The Make preview server is managed automatically; do not start another development server.

```sh
pnpm install
pnpm exec tsc --noEmit
figma make verify-bootstrap
figma make verify-deploy
# Against an already-running instance:
TEST_BASE_URL=http://127.0.0.1:3000 node --test tests/sprint3-api.test.mjs
```

For the production browser check, the verified build was temporarily served with `PORT=3100 pnpm start`; the temporary process was stopped afterward. Playwright was installed only in `/tmp` for inspection and is not an application dependency. Do not use production data for destructive tests.

## Independent sprint: upload fix, dashboard, posts, Things to Do

**Upload root cause.** Payload's client-side upload flow (`/api/upload-instructions` → storage PUT → `/api/media` with an `uploadReference`) stages the file in a temp path and hands hooks `req.file = { data: <empty Buffer>, tempFilePath, size }` before `beforeOperation` runs. The earlier validator ran in `beforeOperation` on the empty buffer and rejected every real upload. Validation now runs in `beforeChange` and reads `tempFilePath` (`src/lib/validate-image.ts`, `src/collections/Media.ts`). Limits are unchanged: JPEG/PNG/WebP, 5 MB, corrupt-image rejection, 40M-pixel decompression cap.

**Added.**
- `activities` collection (public read, admin-only write, unique name/slug, many-to-many with destinations via `Destinations.activities` plus a join field, delete blocked while linked, cache invalidation hooks).
- Public `/things-to-do` and `/things-to-do/[slug]` (statically generated, cached reads tagged `tourism`), with client-side region filter, search, pagination, loading, error and empty states.
- Simplified Admin dashboard (`TourismOverview`): totals, published/draft posts, counts by region and category, quick links, recent content.
- Posts: drafts, publish date, cover image, admin-only writes, drafts hidden from anonymous reads. Posts are **not** yet shown on the public website.
- Media delete guard now also covers activities and posts.
- Seeded 10 proposed activity groups with generic descriptions, no images and no destination links. Admins assign destinations in the Admin panel.

**Executed.** `tsc --noEmit` clean; unit tests (11) pass; `tests/sprint3-api.test.mjs` (11) pass; `tests/browser-verification.mjs` passes at 1440/768/375 including the Things to Do pages; `figma make verify-deploy` succeeds with `/things-to-do` static and `/things-to-do/[slug]` SSG; `git diff --check` clean. A temporary ZZ TEST destination verified the activity filter and the delete guard, then was removed (6 destinations restored).

**Not verified.** Signed-in Admin UI flows (destination create, media upload, posts editing, the dashboard widget render) because Admin login is Figma-only and unavailable to the agent. CLI/Local API checks are not a substitute. CLI writes cannot invalidate the dev server cache, and post-edit freshness on the published site is unproven.

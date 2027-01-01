# Offline presentation checklist

Do the **dress rehearsal on the presentation laptop**, at least a day ahead. The Linux test results are in the table at the end. Windows is untested.

## A day before (with internet)

- [ ] `node -v` shows 24.15.0 or newer. `pnpm -v` works.
- [ ] `pnpm install` finished without errors.
- [ ] `pnpm local:seed` printed `Seed finished`. Run it twice: the second run must say `0 created`.
- [ ] `pnpm local:admin` done. Log in once at /admin and write the credentials in your own notes, **not** in the repository.
- [ ] `pnpm local:build` finished **with internet on this laptop** (a first build downloads a font once). Run it again if it stops at the Next.js notice.
- [ ] Copy the whole `data\` folder somewhere safe (a USB stick) as a backup.
- [ ] Install DB Browser for SQLite and open `data\wisata-riau.db` once (see `DATABASE_SCHEMA.md`).

## Dress rehearsal (turn Wi-Fi off first)

- [ ] Wi-Fi and Ethernet are **off**. Confirm: a page like https://example.com fails to load.
- [ ] `pnpm local:start`, then open http://localhost:3000. The home page loads with photos and fonts.
- [ ] Catalog `/destinations`: search a name, filter by category and region, reset the filters.
- [ ] Open two destination pages. Images load.
- [ ] `/things-to-do` and one activity page load.
- [ ] `/admin`: sign in with email and password (no Figma button needed).
- [ ] **Create** a destination (name, summary, description, region, category, an image). It appears on `/destinations`.
- [ ] **Edit** its name. The public page shows the new name.
- [ ] Link one or two **activities** to it. The activity page lists it.
- [ ] **Upload** a JPEG as media. Try a `.txt` renamed to `.jpg`: it must be refused.
- [ ] **Delete** the test destination.
- [ ] Stop the server (Ctrl+C), start it again. Data and images are still there.
- [ ] Open the database file in DB Browser for SQLite (read-only) and show the `destinations` table.

## Right before presenting

- [ ] Laptop on power. Sleep and screen-saver off.
- [ ] Run only **one** server. Start it 5 minutes early and open every page you will show once.
- [ ] Browser zoom and window size set. Admin already signed in in a second tab.
- [ ] Have the `data\` backup and the reset command ready. A reset is `pnpm local:reset` and then `pnpm local:seed` (about a minute).

## If something breaks

| Problem | Fast fix |
|---|---|
| Server will not start | Read the last 10 lines. Missing secret: step 2 of the guide. Busy port: `$env:PORT="3100"`. |
| Command prints the Next.js security notice and stops | Run it again. |
| Site shows no content | `pnpm local:seed` (safe, it only adds what is missing). |
| Data looks damaged | Stop the server, `pnpm local:reset`, `pnpm local:seed`. The old data is kept in `data-backup-…`. |

## Test results (Linux sandbox, what was actually executed)

| Item | Result |
|---|---|
| App starts, home page loads (dev and production build) | Verified |
| Catalog search, filters, pagination | Verified (browser test, 39 checks at 3 widths) |
| Detail pages from persistent local data | Verified |
| Things to Do pages | Verified |
| Admin login without Figma (API and browser form) | Verified |
| Destination create, read, update, delete through the API as an admin | Verified |
| Admin UI list of destinations with thumbnails | Verified (screenshot) |
| Anonymous writes are refused (403) | Verified |
| Valid upload accepted; fake image and scripted SVG refused | Verified |
| Uploaded files persist after restart | Verified |
| Relationships (region, category, image, activities) save and load | Verified |
| Data persists across restart | Verified |
| Public pages reflect admin create, edit and delete (production build) | Verified |
| Core functions with no network (isolated network namespace, no route out) | Verified: 22/22 API tests, 39 browser checks, admin login |
| Local fonts load with no network | Verified |
| Existing tests still pass (22 tests, local and managed) | Verified |
| Managed build `figma make verify-deploy` | Verified (success) |
| Seed idempotent; reset then reseed | Verified |
| Windows 10/11 PowerShell run | **Not tested** (Linux sandbox only) |
| First-user registration screen in the Admin UI (no admin yet) | **Not tested** (use `pnpm local:admin`) |
| MySQL / MySQL Workbench | **Not implemented**: no MySQL adapter exists for this Payload version |

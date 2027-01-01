# Local setup guide — Wisata Riau (Windows PowerShell)

This runs the existing site and the Payload Admin on your own laptop. The data lives in a SQLite file, uploads live on disk, and the Admin uses email and password. After the one-time install it needs no internet.

> **Honest status:** the commands below were executed and tested on **Linux**. The scripts avoid shell-specific syntax (they are Node scripts), and the lockfile contains the Windows native binaries. A run on Windows itself has **not** been done. Follow "Troubleshooting" if something differs, and run the dress rehearsal in `OFFLINE_PRESENTATION_CHECKLIST.md` on the presentation laptop.

## 0. What you need (once, with internet)

| Tool | Version | Check |
|---|---|---|
| Node.js | **24.15.0 or newer** (Payload requires it; older Node fails at install or start) | `node -v` |
| pnpm | 10.x | `pnpm -v` |
| Git | any | `git --version` |

If `pnpm` is missing: `corepack enable` and then `corepack prepare pnpm@10.34.3 --activate`, or `npm install -g pnpm@10.34.3`.

## 1. Install dependencies (needs internet, once)

```powershell
cd C:\path\to\project
pnpm install
```

Do this **before** the presentation. Keep the `node_modules` folder on the laptop.

## 2. Secret (automatic, nothing to do)

The `pnpm local:*` commands set local mode themselves. `PAYLOAD_SECRET` (it only signs login cookies) is taken from the environment, or from `.env.local`/`.env` if you made one, or else generated once into `data\.local-secret`. You do **not** need a `.env.local`.

> **Important:** if you do create a `.env.local` with `WISATA_LOCAL_MODE=true`, **every** way of starting the project (including the plain `pnpm dev`) uses the local database. Only create it on the machine where you run local mode. To go back to the managed Figma setup, rename it (`Rename-Item .env.local .env.local.off`) and restart. Never commit it.

## 3. Load the demo data (idempotent)

```powershell
pnpm local:seed
```

This creates `data\wisata-riau.db` and `data\media\` and inserts 10 regions, 4 categories, 10 activities (the 10 interests), 41 destinations (95 destination-to-interest links), 8 images and the Home page content, taken from `seed\data.json` and `seed\media\`. The descriptions were written for this demo from general knowledge and contain no opening hours, fees or contacts: have them reviewed before public use.

If you seeded an older database (7 destinations) before, run `pnpm local:seed` again to add the new ones, and `pnpm local:seed --link-existing` once to attach interests to the original 7 (only those that have none; nothing else is changed). It prints `Seed finished: N created, M already present`. Running it again creates nothing new, and it never overwrites a record that already exists (matching is by slug or filename).

The 8 images come from the project's existing demo content (alt text: "Illustrative photography"). Check their licence before publishing the site publicly. They are fine for an internal demo.

## 4. Create the Admin account

```powershell
pnpm local:admin
```

It asks for an email, then the password twice. The password is typed **hidden** (nothing appears on screen), must have 8 characters or more, and is stored only as a hash in the database. Nothing is stored in the repository, and an existing admin is never overwritten. Log in at http://localhost:3000/admin. Use the **Dashboard** link at the top of the left menu to come back to the admin home from any page, and the account menu (top left, your email) to log out; logging out returns to the login form. Non-interactive form:

```powershell
$env:LOCAL_ADMIN_EMAIL = "you@example.local"
$env:LOCAL_ADMIN_PASSWORD = "choose-your-own"
pnpm local:admin
Remove-Item Env:LOCAL_ADMIN_PASSWORD
```

## 5. Start

Development mode (hot reload, slower first page):

```powershell
pnpm local:dev
```

Presentation mode (build once, then fast and stable). Re-run the build after any code change. Data changes made in Admin need no rebuild.

```powershell
pnpm local:build
pnpm local:start
```

Then open:

- Site: http://localhost:3000
- Admin: http://localhost:3000/admin (sign in with the account from step 4)

`next start` prints a warning that the project uses `output: standalone`. This is expected: it still serves the site (tested). Use another port with `$env:PORT = "3100"` before starting.

## 6. Stop

Press **Ctrl+C** in the terminal that is running the server. If a window was closed without stopping it:

```powershell
Get-NetTCPConnection -LocalPort 3000 | Select-Object OwningProcess
Stop-Process -Id <that number>
```

## Commands

| Command | What it does |
|---|---|
| `pnpm local:dev` | Dev server on localhost:3000 (SQLite) |
| `pnpm local:build` / `pnpm local:start` | Production build and server |
| `pnpm local:seed` | Idempotent demo data |
| `pnpm local:admin` | Create the first admin |
| `pnpm local:reset` | Move `data\` to a timestamped backup (see below) |
| `pnpm local:backup` | Copy `data\` to `backups\data-<time>\` (stop the server first) |
| `pnpm local:restore backups\data-<time> --yes` | Put a backup back (the current data is moved aside, not deleted) |
| `pnpm local:package` | Make a clean copy of the project for another laptop (see `PANDUAN_PRESENTASI_OFFLINE.md`) |
| `pnpm local:payload <op>` | The Payload CLI against the local database |

The original scripts (`dev`, `build`, `start`) are unchanged.

## Backup and reset

- **Backup:** stop the server, then copy the whole `data\` folder (database **and** images belong together).
- **Reset (destructive in effect, not in fact):** `pnpm local:reset` stops and asks you to type `reset`. It **moves** `data\` to `data-backup-<timestamp>\` and never deletes. You lose nothing, but the site will have no content until you run `pnpm local:seed`. Stop the server first. To undo, delete the new `data\` and rename the backup folder back.

## Where the data lives

See `DATABASE_SCHEMA.md`: tables, relationships, how the Home page is stored, and how to open the file in DB Browser for SQLite.

## Admin security (local mode)

- Sign-in uses Payload's email/password strategy. Accounts are created **only** with `pnpm local:admin`; the web "create first user" request is refused, so nobody can claim an empty installation.
- After 5 wrong passwords an account is locked for 10 minutes. Sessions last 2 hours and Log out ends the session on the server.
- You cannot delete your own admin account or the last remaining admin.
- Serving over HTTPS? Set `ADMIN_COOKIE_SECURE=true` so the session cookie is marked Secure.
- If you update from an older copy, run `pnpm local:seed` (or `pnpm local:dev`) once so the new login-lock columns are added to the SQLite file before using `local:start`.

## Using the managed (Figma) setup

Nothing was removed. Without `.env.local` the project uses the Figma Content API, Figma login and Figma storage exactly as before, and `figma make verify-deploy` passes. Local mode only activates when `WISATA_LOCAL_MODE=true` is set.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `PAYLOAD_SECRET` error at start | A `PAYLOAD_SECRET` in the environment or `.env.local` is shorter than 16 characters. Remove it (a secret is then generated automatically) or make it longer. |
| Command stops after printing "Your version of Next.js is affected by a known security vulnerability … retry the same command" | Next.js prints this once in a while and exits. Run the same command again; it continues. This is a notice about the project's Next.js version, not about local mode. Updating Next.js is a separate decision and was not done. |
| `EADDRINUSE` / port 3000 busy | Another server is running. Stop it, or set `$env:PORT`. |
| Images missing, `File … is missing on the disk` in the log | `data\media\` and the database got out of sync (one was copied without the other). Restore both from the same backup, or reset and reseed. |
| Admin shows "Log in with Figma" only | You are in managed mode. Check that `.env.local` exists and contains `WISATA_LOCAL_MODE=true`. |
| `pnpm install` cannot fetch binaries | You are offline. Install needs internet once. |
| `pnpm local:build` fails with "Failed to fetch Roboto Mono from Google Fonts" | A first build needs internet once (the Payload admin loads a Google font at build time and caches it in `.next`). Build once while online. After that, `local:start` needs no internet. |
| Fonts look different offline | Fonts are bundled in `public\fonts` (DM Sans and Playfair Display). If a font file is missing, the browser uses system fonts and the pages still work. |
| Cannot reach the site from another device | The server listens on `localhost` only, on purpose. |

## Known limits

- Run **one** Next.js server per project folder at a time (Next.js refuses a second one).
- The first request after `local:dev` starts is slow (compilation). Visit the main pages once before presenting, or use presentation mode.
- A request for a deleted destination's page shows the "not found" screen with HTTP status 200 (the page streams a loading state first). This behaviour already existed.
- Posts are empty (the managed project had none), so the blog area shows its empty state until you add one in Admin.
- Every interest has at least 5 destinations in the seed. The catalog uses pages of 12, so `/destinations` shows 4 pages.

## Automatic first start (offline-ready)

`pnpm local:dev` (or `pnpm local:start`) first runs `pnpm local:init`, which is idempotent and never deletes or overwrites records. It applies the database schema, restores missing seed content from `seed/`, restores any missing media file from `seed/media/`, and provisions the local development administrator. Then the server starts, so `/` shows all content and `/admin` opens the login page. There is no "create first user" screen in local mode.

- Local development login: `admin@wisata-riau.local` / `Riau12345!` (only with `WISATA_LOCAL_MODE=true`). Change it with `LOCAL_ADMIN_EMAIL` and `LOCAL_ADMIN_PASSWORD` before the first start; an existing account keeps its current password.
- Data: `data/wisata-riau.db`. Images: `data/media/` (copies of the originals are in `seed/media/`).
- Check offline behaviour: `node tests/offline-verification.mjs` (blocks all non-localhost traffic and fails if anything external is requested).
- Optional online features: the "Open in Google Maps" link only works with internet. Everything else needs none.

## Plan Your Trip (`/plan-your-trip`)

A five-step planner (basics, interests, destinations, budget and pace, itinerary) that builds a day-by-day plan from the destinations already in the local database, lets the visitor edit it, and downloads a PDF travel guide. It needs no account, no new database table, no environment variable and no network: the itinerary logic is deterministic code (`src/lib/trip-planner.ts`) and the PDF is created in the browser (`src/lib/trip-pdf.ts`, `pdf-lib`). The visitor's plan is kept in that browser's `localStorage` only.

- Run its checks: `node --test tests/trip-planner.test.mjs` (logic) and `node tests/trip-planner-browser.mjs` (browser + downloaded PDF; needs `pdfinfo`, `pdftotext`, `pdfimages` and `pdftoppm` from poppler).
- Data it uses: destination name, summary, photo, region, category and things-to-do tags. Addresses, coordinates, opening hours and ticket prices are shown only when an admin has filled them in; otherwise the planner and PDF say so and never invent them. Google Maps links and QR codes appear only for places that have coordinates or an address.


## Demo Destination Manager (local development only)

`pnpm local:init` (and every local dev-server start) provisions one **demonstration** destination administrator in the local SQLite database. It is a real `destination-admins` account (Payload email/password authentication, salted and hashed password), assigned to the existing destination **Candi Muara Takus** (slug `candi-muara-takus`).

| | |
|---|---|
| Name | Demo Destination Manager |
| Email | `manager.muara@wisatariau.local` |
| Password | `RiauManager123!` |
| Sign in at | `/manage/login` (not `/admin/login`: Payload Admin accepts only the Main Administrator collection) |

It can see and propose changes to Muara Takus, upload photographs, submit new destinations and deletion requests, and follow their status and the reviewer's feedback. It cannot approve anything, edit other destinations, or manage regions, categories or other administrators.

Rules: provisioned only when `WISATA_LOCAL_MODE=true`; idempotent; never changes an existing account's password or assignments; never creates a duplicate destination. If the destination does not exist yet it is skipped and retried on the next start. Override or disable with environment variables (local machine only): `LOCAL_DEMO_MANAGER_EMAIL`, `LOCAL_DEMO_MANAGER_PASSWORD` (8+ characters), `LOCAL_DEMO_MANAGER_NAME`, `LOCAL_DEMO_MANAGER_DESTINATION` (slug), `LOCAL_DEMO_MANAGER=false`. It is a demonstration account, not a production administrator: delete it in Admin → Destination administrators before sharing the data folder.

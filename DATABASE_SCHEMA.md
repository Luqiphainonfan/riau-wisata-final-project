# Database schema — local mode (SQLite)

Everything below was read from the real database file `data/wisata-riau.db` after `pnpm local:seed` (SQLite through `@payloadcms/db-sqlite@4.0.0-beta.3` and libsql, queried with `PRAGMA table_info`, `foreign_key_list` and `index_list`). Row counts are those of a freshly seeded database (41 destinations, 95 activity links; confirmed through the API after seeding).

Payload creates these tables itself the first time the app or a `local:*` script connects to a new database file (it logs "Pulling schema from database"). Do not edit the schema by hand. Use the GUI to **read** data. Change data through the Admin panel, which runs the hooks and the access rules.

## Where things live

| What | Where |
|---|---|
| Database | `data/wisata-riau.db` (one file; `LOCAL_DATABASE_PATH` overrides it) |
| Uploaded images | `data/media/` (`LOCAL_MEDIA_DIR` overrides it). The database stores only the filename and URL. |
| Public image URL | `/api/media/file/<filename>` |
| Everything under `data/` | Git-ignored. Back it up with the **whole folder**. |

## Application tables

| Table | Rows | Purpose |
|---|---:|---|
| `regions` | 10 | Regions (`name`, `slug`) |
| `categories` | 4 | Destination categories (`name`, `slug`) |
| `activities` | 10 | Things to do (`name`, `slug`, `summary`, `description`, `order`, `image_id`) |
| `destinations` | 41 | Destinations (see below) |
| `destinations_rels` | 95 | Many-to-many link table: destination ↔ activity |
| `posts` | 0 | Articles (draft or published through `_status`) |
| `media` | 8 | Image metadata (the files are on disk) |
| `home` | 1 | The **Home global**: a single-row table |
| `home_highlights` | 4 | Array field `highlights` of the Home global |
| `admins` | 1+ | Admin accounts (email, password `hash` and `salt`) |

Supporting tables created by Payload:

- `admins_sessions`
- `folders`, `tags`
- `payload_preferences`
- `payload_locked_documents`
- `payload_migrations`
- `payload_kv`
- `payload_llm_instructions`
- Every `*_rels` table

Every collection also has a `_<name>_v` table (for example `_destinations_v`). These hold the version history. They contain one snapshot per save, with columns prefixed `version_`.

### `destinations`

Primary key `id INTEGER`.

| Column | Type | Notes |
|---|---|---|
| `name`, `summary`, `description` | TEXT NOT NULL | |
| `slug` | TEXT NOT NULL | Unique index `destinations_slug_idx`. Routes use it: `/destinations/<slug>`. |
| `region_id` | INTEGER NOT NULL | FK → `regions.id` |
| `category_id` | INTEGER NOT NULL | FK → `categories.id` |
| `image_id` | INTEGER | FK → `media.id` |
| `address`, `hours`, `fee`, `facilities`, `contact`, `website`, `information_note` | TEXT | Optional |
| `latitude`, `longitude` | numeric | Optional |
| `created_at`, `updated_at` | TEXT (ISO 8601) | |

Indexes: `slug` (unique), `name`, `region`, `category`, `image`, `created_at`, `updated_at`.

All foreign keys use `ON DELETE SET NULL`. This is Payload's default, even for required fields. Deleting a region does not delete its destinations. Payload validates the required relationship the next time the document is saved.

### How the many-to-many "destination ↔ activities" is stored

Payload keeps `hasMany` relationships in a table named `<collection>_rels`:

```
destinations_rels(id, order, parent_id → destinations.id, path, activities_id → activities.id, admins_id → admins.id)
```

- One row per link.
- `path` is `activities`.
- `order` keeps the ordering the editor chose.
- Deleting either side cascades (`ON DELETE CASCADE`).
- `admins_id` holds references to admins (the `createdBy` / `updatedBy` values Payload records when an admin saves a record). It is empty for seeded rows, because the seed runs without a signed-in user. These rows are **not** counted in the 95.

Seeded rows: 95 (every destination has at least one interest; each of the 10 interests has 5 to 17 destinations). Query:

```sql
SELECT d.name, a.name AS activity
FROM destinations_rels r
JOIN destinations d ON d.id = r.parent_id
JOIN activities a   ON a.id = r.activities_id
WHERE r.path = 'activities';
```

### How the Home global is stored

A global is a table with **one row** (`home`), not a collection.

- Single images are columns: `hero_id`, `city_id`, `highlands_id`, `mosque_id`, each a FK → `media.id`.
- The `highlights` array lives in its own child table `home_highlights`:
  - `id` is a TEXT primary key.
  - `_parent_id` references `home.id` and cascades on delete.
  - `_order` is the position.
  - `month` and `place` are required text.
  - `image_id` is a FK → `media.id`.

### `media`

The row holds metadata only:

- `alt` (required)
- `filename` (unique index), `url`, `mime_type`, `filesize`, `width`, `height`
- `focal_x`, `focal_y`
- `original_*` columns for the generated `original` size
- `_h_folders_id` → `folders.id`

Seeded images are stored as, for example, `city-original-original.jpg` (`data/media/` holds the files). This naming comes from the existing upload configuration and is unchanged. Uploads that are not JPEG, PNG or WebP are rejected, as are files whose content does not match the type and SVGs with scripts. Both were tested.

## ER diagram (verified relationships)

```mermaid
erDiagram
    regions      ||--o{ destinations : "region_id (required)"
    categories   ||--o{ destinations : "category_id (required)"
    media        ||--o{ destinations : "image_id"
    media        ||--o{ activities   : "image_id"
    media        ||--o{ posts        : "cover_image_id"
    media        ||--o{ home         : "hero_id, city_id, highlands_id, mosque_id"
    home         ||--o{ home_highlights : "_parent_id (cascade)"
    media        ||--o{ home_highlights : "image_id"
    destinations ||--o{ destinations_rels : "parent_id (cascade)"
    activities   ||--o{ destinations_rels : "activities_id (cascade)"
    admins       ||--o{ destinations_rels : "admins_id (createdBy/updatedBy)"
    folders      ||--o{ media : "_h_folders_id"

    regions { int id PK
              text name UK
              text slug UK }
    categories { int id PK
                 text name UK
                 text slug UK }
    activities { int id PK
                 text name UK
                 text slug UK
                 text summary
                 int image_id FK
                 numeric order }
    destinations { int id PK
                   text name
                   text slug UK
                   text summary
                   text description
                   int region_id FK
                   int category_id FK
                   int image_id FK
                   numeric latitude
                   numeric longitude }
    destinations_rels { int id PK
                        int parent_id FK
                        text path
                        int activities_id FK
                        int admins_id FK
                        int order }
    posts { int id PK
            text title
            text slug UK
            int cover_image_id FK
            text _status }
    media { int id PK
            text alt
            text filename UK
            text mime_type
            int width
            int height }
    home { int id PK
           int hero_id FK
           int city_id FK
           int highlands_id FK
           int mosque_id FK }
    home_highlights { text id PK
                      int _parent_id FK
                      text month
                      text place
                      int image_id FK }
    admins { int id PK
             text email UK
             text hash
             text salt }
```

`regions`, `categories`, `activities` and `posts` all have unique indexes on `slug`. `regions`, `categories` and `activities` also have a unique index on `name`.

## Inspecting it with a GUI

SQLite needs a SQLite tool. MySQL Workbench, phpMyAdmin and similar tools will **not** open it, because there is no MySQL server.

**DB Browser for SQLite** (free, Windows installer):

1. Install it from sqlitebrowser.org.
2. Choose **Open Database** and select `data\wisata-riau.db`.
3. For browsing and queries, tick **Open Read Only** in the open dialog. The app can keep running.
4. Use **Browse Data** for rows and **Database Structure** for the DDL. **Execute SQL** runs queries.

**DBeaver Community** (alternative):

1. Choose **New Database Connection → SQLite**.
2. Set **Path** to `data\wisata-riau.db`.
3. Let it download the driver the first time (needs internet once). DB Browser for SQLite needs no download, which is why it is the recommendation for an offline demo.

Safe reads while the app runs: DB Browser opened read-only (or any SELECT) is fine. The app uses SQLite's own locking. **Do not write from the GUI while the app is running.** A write from the GUI bypasses Payload's validation and hooks, and the cache of public pages will not refresh.

Useful queries:

```sql
SELECT d.name, r.name AS region, c.name AS category, m.filename
FROM destinations d
JOIN regions r ON r.id = d.region_id
JOIN categories c ON c.id = d.category_id
LEFT JOIN media m ON m.id = d.image_id;

SELECT * FROM home;
SELECT * FROM home_highlights ORDER BY _order;
SELECT name, slug FROM activities ORDER BY "order";
```

## Sprint 5 additions
Tables `destination_admins` (+ `_rels` for assigned destinations, `_sessions`), `destination_submissions` (+ `_history`, `_rels`), `submission_photos`, `destinations_gallery`; columns `media.credit`, `media.source_url`, `destination_admins_id` on every `*_rels` table that stores createdBy/updatedBy. See SPRINT5.md.

// Dry-run of the schema/seed migration on a COPY of the working data. The real database is never opened for writing.
//   node scripts/migration-check.mjs            (or: pnpm local:migrate-check)
// It copies data/ to a temporary folder, runs `local:init` there twice (schema push + idempotent seed), and checks that
// every existing destination, slug, relationship, media assignment, region, category, activity, story and
// administrator survived unchanged and that nothing was duplicated. Exit code 1 on any difference.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

const dataDir = path.resolve(process.env.LOCAL_DATA_DIR || "data")
const source = path.join(dataDir, "wisata-riau.db")
if (!fs.existsSync(source)) { console.error(`No database at ${source}`); process.exit(2) }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wisata-migrate-"))
fs.cpSync(dataDir, tmp, { recursive: true, filter: (f) => !f.includes("auto-backups") })
const copy = path.join(tmp, "wisata-riau.db")

const read = (file) => {
  const db = new DatabaseSync(file, { readOnly: true })
  const all = (sql) => db.prepare(sql).all().map((r) => ({ ...r }))
  const tableExists = (t) => db.prepare("select 1 from sqlite_master where name = ?").get(t)
  const snap = {
    destinations: all("select id, slug, name, summary, description, region_id, category_id, image_id, address, latitude, longitude, hours, fee, facilities, contact, website from destinations order by id"),
    destinationActivities: all("select parent_id, activities_id from destinations_rels where path = 'activities' order by parent_id, activities_id"),
    regions: all("select id, name, slug from regions order by id"),
    categories: all("select id, name, slug from categories order by id"),
    activities: all("select id, name, slug, image_id from activities order by id"),
    stories: all("select id, source_url, title, image_id from stories order by id"),
    media: all("select id, filename, alt from media order by id"),
    admins: all("select id, email, hash, salt from admins order by id"),
    destinationAdmins: tableExists("destination_admins") ? all("select id, email, hash, salt from destination_admins order by id") : [],
  }
  db.close()
  return snap
}
const run = (label) => {
  // Output goes to a file: the init script exits right after printing, which can truncate a pipe.
  const log = path.join(tmp, `${label.replace(/\s/g, "-")}.log`)
  const fd = fs.openSync(log, "w")
  const r = spawnSync(process.execPath, ["scripts/local.mjs", "init"], { env: { ...process.env, LOCAL_DATA_DIR: tmp, LOCAL_DATABASE_PATH: "", LOCAL_MEDIA_DIR: "" }, stdio: ["ignore", fd, fd] })
  fs.closeSync(fd)
  const out = fs.readFileSync(log, "utf8")
  if (r.status !== 0) { console.error(`${label} failed:\n${out}`); process.exit(1) }
  return out
}
const before = read(copy)
const first = run("first init")
const afterFirst = read(copy)
const second = run("second init")
const afterSecond = read(copy)

const problems = []
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
for (const key of Object.keys(before)) {
  const after = new Map(afterFirst[key].map((r) => [JSON.stringify(r.id ?? [r.parent_id, r.activities_id]), r]))
  for (const row of before[key]) {
    const k = JSON.stringify(row.id ?? [row.parent_id, row.activities_id])
    if (!after.has(k)) problems.push(`${key}: record ${k} disappeared`)
    else if (!same(row, after.get(k))) problems.push(`${key}: record ${k} changed: ${JSON.stringify(row)} -> ${JSON.stringify(after.get(k))}`)
  }
}
const slugs = afterFirst.destinations.map((d) => d.slug)
if (new Set(slugs).size !== slugs.length) problems.push("duplicate destination slugs")
if (!same(afterFirst, afterSecond)) problems.push("a second init changed the data (seed is not idempotent)")
console.log(`destinations ${before.destinations.length} -> ${afterFirst.destinations.length} -> ${afterSecond.destinations.length}; media ${before.media.length} -> ${afterFirst.media.length}; administrators ${before.admins.length} -> ${afterFirst.admins.length}; destination administrators ${before.destinationAdmins.length} -> ${afterFirst.destinationAdmins.length}`)
console.log(/safety/.test(first) ? "pre-init safety copy: written" : "pre-init safety copy: MISSING")
fs.rmSync(tmp, { recursive: true, force: true })
if (problems.length) { console.error("MIGRATION CHECK FAILED:\n - " + problems.join("\n - ")); process.exit(1) }
console.log("MIGRATION CHECK PASSED: existing records, slugs, relationships, media assignments and accounts are unchanged; init is idempotent.")

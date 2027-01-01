// One idempotent command that makes a fresh or wiped checkout ready: database + schema, seed content,
// local media files, and the local development admin. Never deletes or overwrites existing records.
import fs from "node:fs"
import path from "node:path"
import { getPayload } from "payload"
import config from "../src/payload.config"
import { ensureDemoDestinationAdmin, ensureLocalAdmin } from "../src/lib/local-admin"

if (process.env.WISATA_LOCAL_MODE !== "true") throw new Error("Refusing to run outside local mode. Run via: pnpm local:init")
const root = process.cwd()
const dataDir = path.resolve(process.env.LOCAL_DATA_DIR || "data")
const mediaDir = path.resolve(process.env.LOCAL_MEDIA_DIR || path.join(dataDir, "media"))
console.log(`[init] database : ${path.resolve(process.env.LOCAL_DATABASE_PATH || path.join(dataDir, "wisata-riau.db"))}`)
console.log(`[init] media    : ${mediaDir}`)

// 0) Safety copy of the database before anything can change its schema or content. Keeps the newest 5 copies in
// data/auto-backups (SQLite file only; images are never modified by init). Never deletes anything but older copies.
{
  const dbFile = path.resolve(process.env.LOCAL_DATABASE_PATH || path.join(dataDir, "wisata-riau.db"))
  if (fs.existsSync(dbFile) && fs.statSync(dbFile).size > 0) {
    const dir = path.join(path.dirname(dbFile), "auto-backups")
    fs.mkdirSync(dir, { recursive: true })
    const copy = path.join(dir, `wisata-riau-${new Date().toISOString().replace(/[:.]/g, "-")}.db`)
    fs.copyFileSync(dbFile, copy)
    const old = fs.readdirSync(dir).filter((f) => f.endsWith(".db")).sort().slice(0, -5)
    for (const f of old) fs.rmSync(path.join(dir, f))
    console.log(`[init] safety   : ${path.relative(root, copy)}`)
  }
}

// 1) Seed (creates only what is missing; shares this process via LOCAL_INIT).
process.env.LOCAL_INIT = "1"
await import("./seed-local")

// 2) Media files: every media record must have its file on disk; restore from the trusted seed copy if not.
const payload = await getPayload({ config })
const media = await payload.find({ collection: "media", pagination: false, depth: 0, overrideAccess: true })
const seedDir = path.join(root, "seed/media")
const problems: string[] = []
let restored = 0
for (const m of media.docs as { filename?: string; url?: string }[]) {
  if (!m.filename) continue
  if (/^https?:/i.test(m.url || "")) problems.push(`${m.filename}: points to a remote URL`)
  const target = path.join(mediaDir, m.filename)
  if (fs.existsSync(target) && fs.statSync(target).size > 0) continue
  const candidates = [m.filename, m.filename.replace(/-original(\.[^.]+)$/, "$1")].map((n) => path.join(seedDir, n))
  const source = candidates.find((c) => fs.existsSync(c))
  if (source) {
    fs.copyFileSync(source, target)
    restored++
  } else problems.push(`${m.filename}: file missing and no copy in seed/media`)
}
console.log(`[init] media    : ${media.totalDocs} records, ${restored} file(s) restored, ${problems.length} problem(s)`)

// 3) Required content must exist.
const counts: Record<string, number> = {}
for (const collection of ["destinations", "regions", "categories", "activities", "stories"] as const)
  counts[collection] = (await payload.count({ collection, overrideAccess: true })).totalDocs
const home = await payload.findGlobal({ slug: "home", depth: 0, overrideAccess: true })
console.log(`[init] content  : ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}, home hero ${home.hero ? "set" : "MISSING"}`)
if (!counts.destinations || !counts.stories || !home.hero) problems.push("required content is missing (destinations, stories or homepage)")

// 4) Local development admin (never prints the password).
const admin = await ensureLocalAdmin(payload)
console.log(`[init] admin    : ${admin.email} -> ${admin.status}${"reason" in admin ? ` (${admin.reason})` : ""}`)

const demo = await ensureDemoDestinationAdmin(payload)
console.log(`[init] manager  : ${demo.email} -> ${demo.status}${demo.reason ? ` (${demo.reason})` : ""}`)

if (problems.length) {
  console.error("[init] PROBLEMS:\n - " + problems.join("\n - "))
  process.exit(1)
}
console.log("[init] ready")
process.exit(0)

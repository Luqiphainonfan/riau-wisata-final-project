// Persistence across an application restart. Usage:
//   node tests/persistence-restart.mjs edit     (edits one destination through the API, verifies SQLite, API and public page)
//   ...stop and restart the application...
//   node tests/persistence-restart.mjs verify   (re-reads SQLite, API and the public page)
//   node tests/persistence-restart.mjs restore  (puts the original values back)
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD; optional LOCAL_DATABASE_PATH, TEST_SLUG.
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

const base = process.env.TEST_BASE_URL
const slug = process.env.TEST_SLUG || "air-terjun-guruh-gemurai"
const dbFile = path.resolve(process.env.LOCAL_DATABASE_PATH || "data/wisata-riau.db")
const stateFile = path.resolve("data/.persistence-test.json")
const marker = "S52-persist"
const expected = {
  address: `Jl. Persistensi No. 5, Teluk Kuantan (${marker})`,
  hours: "Setiap hari 08:00-17:00",
  fee: "Rp 7.500 dewasa / Rp 3.500 anak",
  facilities: "Parkir\nToilet\nMushola",
  contact: "+62 760 555 0100",
  website: "https://example.org/persistensi",
  latitude: -0.4412,
  longitude: 101.5231,
}
const columns = { address: "address", hours: "hours", fee: "fee", facilities: "facilities", contact: "contact", website: "website", latitude: "latitude", longitude: "longitude" }

const fromDatabase = () => {
  const db = new DatabaseSync(dbFile, { readOnly: true })
  try {
    return db.prepare(`SELECT ${Object.values(columns).join(", ")} FROM destinations WHERE slug = ?`).get(slug)
  } finally {
    db.close()
  }
}
const check = async (values, label) => {
  const row = fromDatabase()
  const api = await (await fetch(new URL(`/api/destinations?where[slug][equals]=${slug}&depth=0`, base))).json()
  for (const key of Object.keys(columns)) {
    assert.deepEqual(row[columns[key]] ?? null, values[key] ?? null, `${label}: database column ${key}`)
    assert.deepEqual(api.docs[0][key] ?? null, values[key] ?? null, `${label}: API field ${key}`)
  }
  const html = await (await fetch(new URL(`/destinations/${slug}`, base))).text()
  if (values.address) for (const text of [values.address, values.hours, values.fee, values.contact, "Parkir", "Toilet", "Mushola"]) assert.ok(html.includes(text.replace(/&/g, "&amp;")), `${label}: public page shows "${text}"`)
  else assert.ok(!html.includes(marker), `${label}: public page no longer shows the test data`)
  console.log(`ok - ${label}: database, API and public page agree`)
}
const login = async () => {
  const r = await fetch(new URL("/api/admins/login", base), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.TEST_ADMIN_EMAIL, password: process.env.TEST_ADMIN_PASSWORD }) })
  assert.equal(r.status, 200)
  return r.headers.getSetCookie().find((c) => c.startsWith("payload-token=")).split(";")[0]
}
const patch = async (values) => {
  const cookie = await login()
  const found = await (await fetch(new URL(`/api/destinations?where[slug][equals]=${slug}&depth=0`, base))).json()
  const r = await fetch(new URL(`/api/destinations/${found.docs[0].id}?depth=0`, base), { method: "PATCH", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(values) })
  assert.equal(r.status, 200, await r.clone().text())
}
const phase = process.argv[2]
if (phase === "edit") {
  const original = fromDatabase()
  fs.writeFileSync(stateFile, JSON.stringify(original))
  await patch(expected)
  await new Promise((r) => setTimeout(r, 2500)) // let the public page cache refresh
  await check(expected, "after save")
} else if (phase === "verify") {
  await check(expected, "after restart")
} else if (phase === "restore") {
  const original = JSON.parse(fs.readFileSync(stateFile, "utf8"))
  await patch(original)
  await new Promise((r) => setTimeout(r, 2500))
  await check(original, "restored")
  fs.unlinkSync(stateFile)
} else throw new Error("Usage: edit | verify | restore")

// Local uploads across an application restart. Usage:
//   node tests/media-persistence.mjs upload    (upload an image, attach it to a new destination, verify DB + disk + HTTP + page)
//   ...restart the application...
//   node tests/media-persistence.mjs verify    (same checks again)
//   node tests/media-persistence.mjs replace   (replace the image; the old file must be gone, the page must use the new one)
//   node tests/media-persistence.mjs cleanup
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { adminLogin, api, call, mediaDir, seedImage, seedImages, sleep, text, uploadForm } from "./_helpers.mjs"

const stateFile = path.resolve("data/.media-test.json")
const dbFile = path.resolve(process.env.LOCAL_DATABASE_PATH || "data/wisata-riau.db")
const state = () => JSON.parse(fs.readFileSync(stateFile, "utf8"))
const admin = await adminLogin()
const row = (id) => {
  const db = new DatabaseSync(dbFile, { readOnly: true })
  try {
    return db.prepare("select m.filename, m.url, d.image_id, d.slug from media m left join destinations d on d.image_id = m.id where m.id = ?").get(id)
  } finally { db.close() }
}
async function check(label) {
  const { mediaId, filename } = state()
  const r = row(mediaId)
  assert.equal(r.filename, filename, `${label}: database filename`)
  assert.ok(fs.existsSync(path.join(mediaDir, filename)), `${label}: file on local disk`)
  assert.ok(fs.statSync(path.join(mediaDir, filename)).size > 1000)
  assert.ok(r.url.startsWith("/api/media/file/"), `${label}: local URL, not a remote one`)
  assert.equal((await call(r.url)).status, 200, `${label}: served by the local app`)
  assert.ok(r.image_id, `${label}: attached to the destination record`)
  await sleep(1500)
  assert.ok((await text(`/destinations/${r.slug}`)).includes(path.basename(filename, path.extname(filename))), `${label}: public page uses it`)
  console.log(`ok - ${label}`)
}
const phase = process.argv[2]
if (phase === "upload") {
  const region = (await (await api(null, "GET", "/api/regions?limit=1&depth=0")).json()).docs[0].id
  const category = (await (await api(null, "GET", "/api/categories?limit=1&depth=0")).json()).docs[0].id
  const up = await call("/api/media", { method: "POST", headers: { Cookie: admin }, body: uploadForm(seedImage(seedImages()[0]), `s52-persist-a.jpg`, { alt: "Persistence test image" }) })
  assert.equal(up.status, 201)
  const media = (await up.json()).doc
  const d = await (await api(admin, "POST", "/api/destinations", { name: `S52 Media Persist ${Date.now().toString(36)}`, summary: "s", description: "d", region, category, image: media.id })).json()
  fs.writeFileSync(stateFile, JSON.stringify({ mediaId: media.id, filename: media.filename, destinationId: d.doc.id }))
  await check("after upload")
} else if (phase === "verify") await check("after restart")
else if (phase === "replace") {
  const { mediaId, filename } = state()
  const r = await call(`/api/media/${mediaId}`, { method: "PATCH", headers: { Cookie: admin }, body: uploadForm(seedImage(seedImages()[1]), "s52-persist-b.jpg", { alt: "Persistence test image (replaced)" }) })
  assert.equal(r.status, 200)
  const media = (await r.json()).doc
  assert.notEqual(media.filename, filename)
  assert.ok(!fs.existsSync(path.join(mediaDir, filename)), "the old file was removed, not left orphaned")
  fs.writeFileSync(stateFile, JSON.stringify({ ...state(), filename: media.filename }))
  await check("after replace")
} else if (phase === "cleanup") {
  const { mediaId, destinationId } = state()
  await api(admin, "DELETE", `/api/destinations/${destinationId}`)
  assert.equal((await api(admin, "DELETE", `/api/media/${mediaId}`)).status, 200)
  assert.ok(!fs.existsSync(path.join(mediaDir, state().filename)), "file deleted with its record")
  fs.unlinkSync(stateFile)
  console.log("ok - cleaned up")
} else throw new Error("Usage: upload | verify | replace | cleanup")

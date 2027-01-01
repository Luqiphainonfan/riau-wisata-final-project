// Authenticated destination/media lifecycle against the real database over HTTP.
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD. Creates and removes its own records.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import sharp from "sharp"
import { randomBytes } from "node:crypto"

const base = process.env.TEST_BASE_URL
const email = process.env.TEST_ADMIN_EMAIL
const password = process.env.TEST_ADMIN_PASSWORD
if (!base || !email || !password) throw new Error("Set TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD.")

const tag = `ZZ Lifecycle ${Date.now().toString(36)}`
let cookie = ""
const createdMedia = []
const createdDestinations = []
const url = (p) => new URL(p, base)
const api = (path, init = {}) =>
  fetch(url(path), { ...init, headers: { ...(init.json ? { "Content-Type": "application/json" } : {}), Cookie: init.anon ? "" : cookie, ...(init.headers ?? {}) }, body: init.json ? JSON.stringify(init.json) : init.body })
const count = async (collection) => (await (await api(`/api/${collection}?limit=0&depth=0`)).json()).totalDocs

async function image(format, { width = 320, height = 200 } = {}) {
  const raw = sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 90 } } })
  return raw[format]().toBuffer()
}
async function upload(buffer, { name, type, alt = "Test image", anon = false }) {
  const form = new FormData()
  if (alt !== null) form.set("_payload", JSON.stringify({ alt }))
  form.set("file", new Blob([buffer], { type }), name)
  return api("/api/media", { method: "POST", body: form, anon })
}
async function validUpload(format, alt) {
  const response = await upload(await image(format), { name: `${tag.replace(/ /g, "-")}-${randomBytes(3).toString("hex")}.${format === "jpeg" ? "jpg" : format}`, type: `image/${format}`, alt })
  assert.equal(response.status, 201, await response.clone().text())
  const body = await response.json()
  createdMedia.push(body.doc.id)
  return body.doc
}

before(async () => {
  const response = await fetch(url("/api/admins/login"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })
  assert.equal(response.status, 200)
  cookie = response.headers.getSetCookie().find((c) => c.startsWith("payload-token=")).split(";")[0]
})
after(async () => {
  for (const id of createdDestinations) await api(`/api/destinations/${id}`, { method: "DELETE" })
  for (const id of createdMedia) await api(`/api/media/${id}`, { method: "DELETE" })
})

let region, category, valid, destination
before(async () => {
  region = (await (await api("/api/regions?limit=1&sort=name")).json()).docs[0]
  category = (await (await api("/api/categories?limit=1&sort=name")).json()).docs[0]
  valid = { name: `${tag} Park`, summary: "A test summary.", description: "A longer test description.", region: region.id, category: category.id }
})

test("invalid destination input is rejected and nothing is stored", async () => {
  const before = await count("destinations")
  const bad = [
    ["missing name", { ...valid, name: undefined }],
    ["name too short", { ...valid, name: "ab" }],
    ["blank name", { ...valid, name: "   " }],
    ["name too long", { ...valid, name: "x".repeat(161) }],
    ["missing summary", { ...valid, summary: undefined }],
    ["summary too long", { ...valid, summary: "s".repeat(401) }],
    ["missing region", { ...valid, region: undefined }],
    ["missing category", { ...valid, category: undefined }],
    ["unknown region", { ...valid, region: 99999999 }],
    ["unknown image", { ...valid, image: 99999999 }],
    ["unknown activity", { ...valid, activities: [99999999] }],
    ["script URL", { ...valid, website: "javascript:alert(1)" }],
    ["malformed URL", { ...valid, website: "not a url" }],
    ["latitude out of range", { ...valid, latitude: 123 }],
    ["longitude out of range", { ...valid, longitude: -181 }],
  ]
  for (const [label, data] of bad) {
    const response = await api("/api/destinations", { method: "POST", json: data })
    assert.equal(response.status, 400, `${label}: ${response.status}`)
  }
  assert.equal(await count("destinations"), before)
})

test("create, read, edit and persist a destination; the public site reflects each change", async () => {
  const total = await count("destinations")
  const created = await api("/api/destinations", { method: "POST", json: { ...valid, address: "Jl. Uji 1", website: "https://example.org" } })
  assert.equal(created.status, 201, await created.clone().text())
  destination = (await created.json()).doc
  createdDestinations.push(destination.id)
  assert.ok(destination.slug)
  assert.equal(await count("destinations"), total + 1)

  // Admin read, then public API and public detail page show the record.
  const read = await (await api(`/api/destinations/${destination.id}?depth=1`)).json()
  assert.equal(read.name, valid.name)
  assert.equal(read.region.id, region.id)
  const publicList = await (await api(`/api/destinations?where[slug][equals]=${destination.slug}&depth=0`, { anon: true })).json()
  assert.equal(publicList.totalDocs, 1)
  let page = await (await fetch(url(`/destinations/${destination.slug}`))).text()
  assert.ok(page.includes(valid.name), "detail page shows created name")

  // Edit and confirm persistence through fresh reads and the public page.
  const edited = await api(`/api/destinations/${destination.id}`, { method: "PATCH", json: { summary: "An edited summary.", description: "Edited description text.", hours: "08:00 - 17:00" } })
  assert.equal(edited.status, 200, await edited.clone().text())
  const again = await (await api(`/api/destinations/${destination.id}?depth=0`)).json()
  assert.equal(again.summary, "An edited summary.")
  assert.equal(again.hours, "08:00 - 17:00")
  page = await (await fetch(url(`/destinations/${destination.slug}`))).text()
  assert.ok(page.includes("Edited description text."), "detail page shows edited description")
  assert.ok(page.includes("08:00 - 17:00"), "detail page shows edited hours")
  // A rename must show in the catalog API and on the detail page.
  const renamed = await (await api(`/api/destinations/${destination.id}`, { method: "PATCH", json: { name: `${tag} Park Renamed` } })).json()
  destination = renamed.doc
  const catalog = await (await api(`/api/destinations?where[name][like]=${encodeURIComponent(tag)}&depth=0`, { anon: true })).json()
  assert.ok(catalog.docs.some((d) => d.name === `${tag} Park Renamed`))
  page = await (await fetch(url(`/destinations/${destination.slug}`))).text()
  assert.ok(page.includes("Renamed"), "detail page shows renamed destination")
})

test("valid JPEG, PNG and WebP uploads succeed and are served", async () => {
  for (const format of ["jpeg", "png", "webp"]) {
    const doc = await validUpload(format, `Valid ${format}`)
    const served = await fetch(url(doc.url))
    assert.equal(served.status, 200, `${format} served`)
    assert.match(served.headers.get("content-type"), new RegExp(`image/${format}`))
    const meta = await sharp(Buffer.from(await served.arrayBuffer())).metadata()
    assert.equal(meta.format, format)
  }
})

test("invalid, spoofed, corrupt, empty and oversized uploads are rejected", async () => {
  const before = await count("media")
  const png = await image("png")
  const oversized = await sharp(randomBytes(1800 * 1800 * 3), { raw: { width: 1800, height: 1800, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer()
  assert.ok(oversized.length > 5 * 1024 * 1024, "fixture exceeds 5 MB")
  const cases = [
    ["text renamed .jpg", Buffer.from("this is not an image"), "fake.jpg", "image/jpeg"],
    ["PDF", Buffer.from("%PDF-1.4 fake"), "doc.pdf", "application/pdf"],
    ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), "x.svg", "image/svg+xml"],
    ["GIF", Buffer.from("GIF89a\x01\x00\x01\x00"), "x.gif", "image/gif"],
    ["PNG bytes declared as JPEG", png, "lie.jpg", "image/jpeg"],
    ["truncated PNG", png.subarray(0, Math.floor(png.length / 2)), "cut.png", "image/png"],
    ["empty file", Buffer.alloc(0), "empty.png", "image/png"],
    ["oversized PNG", oversized, "huge.png", "image/png"],
  ]
  for (const [label, data, name, type] of cases) {
    const response = await upload(data, { name, type })
    assert.ok([400, 413].includes(response.status), `${label}: ${response.status} ${await response.text()}`)
  }
  const noAlt = await upload(png, { name: "noalt.png", type: "image/png", alt: null })
  assert.equal(noAlt.status, 400, "alt text is required")
  assert.equal(await count("media"), before, "no rejected upload was stored")
})

test("unauthenticated uploads are refused", async () => {
  const before = await count("media")
  const response = await upload(await image("png"), { name: "anon.png", type: "image/png", anon: true })
  assert.ok([401, 403].includes(response.status), String(response.status))
  assert.equal(await count("media"), before)
})

test("upload, replace and safely delete a destination image", async () => {
  const first = await validUpload("jpeg", "First image")
  const second = await validUpload("png", "Second image")
  const link = await api(`/api/destinations/${destination.id}`, { method: "PATCH", json: { image: first.id } })
  assert.equal(link.status, 200)
  let read = await (await api(`/api/destinations/${destination.id}?depth=1`)).json()
  assert.equal(read.image.id, first.id)
  let page = await (await fetch(url(`/destinations/${destination.slug}`))).text()
  assert.ok(page.includes(first.filename.replace(/\.[^.]+$/, "")), "detail page uses first image")

  // In-use media cannot be deleted.
  const blocked = await api(`/api/media/${first.id}`, { method: "DELETE" })
  assert.ok(blocked.status >= 400, `in-use delete: ${blocked.status}`)
  assert.equal((await api(`/api/media/${first.id}`)).status, 200)

  // Replace, then the old image is unused and can be removed with its file.
  assert.equal((await api(`/api/destinations/${destination.id}`, { method: "PATCH", json: { image: second.id } })).status, 200)
  read = await (await api(`/api/destinations/${destination.id}?depth=1`)).json()
  assert.equal(read.image.id, second.id)
  page = await (await fetch(url(`/destinations/${destination.slug}`))).text()
  assert.ok(page.includes(second.filename.replace(/\.[^.]+$/, "")), "detail page uses replacement image")
  assert.equal((await fetch(url(first.url))).status, 200)
  const removed = await api(`/api/media/${first.id}`, { method: "DELETE" })
  assert.equal(removed.status, 200, await removed.clone().text())
  assert.equal((await fetch(url(first.url))).status, 404, "old file is gone from storage")
  assert.equal((await fetch(url(second.url))).status, 200, "replacement is untouched")
})

test("deleting a destination removes it everywhere and leaves its media intact", async () => {
  const withImage = await (await api(`/api/destinations/${destination.id}?depth=0`)).json()
  const mediaId = withImage.image
  assert.ok(mediaId, "destination has an image")
  const total = await count("destinations")
  const removed = await api(`/api/destinations/${destination.id}`, { method: "DELETE" })
  assert.equal(removed.status, 200, await removed.clone().text())
  createdDestinations.splice(createdDestinations.indexOf(destination.id), 1)
  assert.equal(await count("destinations"), total - 1)
  assert.equal((await api(`/api/destinations/${destination.id}`)).status, 404)
  const catalog = await (await api(`/api/destinations?where[slug][equals]=${destination.slug}&depth=0`, { anon: true })).json()
  assert.equal(catalog.totalDocs, 0)
  const page = await fetch(url(`/destinations/${destination.slug}`))
  const text = await page.text()
  assert.ok(page.status === 404 || /NEXT_HTTP_ERROR_FALLBACK;404|not-found|noindex/i.test(text), "detail page is gone")
  assert.ok(!text.includes("Renamed"), "deleted content is not rendered")
  // The (possibly shared) image is not removed together with the destination.
  assert.equal((await api(`/api/media/${mediaId}`)).status, 200)
})

test("referenced regions and categories cannot be deleted", async () => {
  const used = await (await api("/api/destinations?limit=1&depth=0")).json()
  const { region: regionId, category: categoryId } = used.docs[0]
  const r = await api(`/api/regions/${regionId}`, { method: "DELETE" })
  const c = await api(`/api/categories/${categoryId}`, { method: "DELETE" })
  assert.ok(r.status >= 400 && c.status >= 400, `${r.status}/${c.status}`)
  assert.equal((await api(`/api/regions/${regionId}`)).status, 200)
  assert.equal((await api(`/api/categories/${categoryId}`)).status, 200)
})

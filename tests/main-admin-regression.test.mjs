// Sprint 5.2 Phase 3: executes every Main Administrator function over HTTP and checks the result in the API,
// on disk and on the public pages. Creates its own records and removes them (homepage values are restored).
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { adminLogin, api, call, destLogin, j, mediaDir, restLogin, run, seedImage, seedImages, sleep, text, uploadForm } from "./_helpers.mjs"

let admin
const ids = { media: [], destinations: [], regions: [], categories: [], activities: [], stories: [], posts: [], admins: [] }
const wait = () => sleep(2500) // public pages refresh through cache invalidation hooks

async function uploadMedia(alt, file) {
  const r = await call("/api/media", { method: "POST", headers: { Cookie: admin }, body: uploadForm(seedImage(file), `s52-${run}-${file}`, { alt }) })
  assert.equal(r.status, 201, `upload: ${await r.clone().text()}`)
  const doc = (await r.json()).doc
  ids.media.push(doc.id)
  return doc
}
const get = async (p) => (await j(admin, "GET", p)).body

before(async () => {
  admin = await adminLogin()
})
after(async () => {
  for (const [collection, list] of [["destination-admins", ids.admins], ["stories", ids.stories], ["posts", ids.posts], ["activities", ids.activities], ["destinations", ids.destinations], ["regions", ids.regions], ["categories", ids.categories], ["media", ids.media]])
    for (const id of list) await api(admin, "DELETE", `/api/${collection}/${id}`)
})

test("Destination management: list, search, create, edit, persist, validate, photos, delete", async () => {
  const regions = (await get("/api/regions?limit=1&depth=0")).docs
  const categories = (await get("/api/categories?limit=2&depth=0")).docs
  const list = await get("/api/destinations?limit=5&depth=0")
  assert.ok(list.totalDocs >= 40, "list shows existing destinations")
  const search = await get(`/api/destinations?where[name][like]=Muara&depth=0`)
  assert.ok(search.docs.some((d) => /Muara Takus/.test(d.name)), "search finds Muara Takus")

  const photo1 = await uploadMedia("First test photograph", seedImages()[0])
  const photo2 = await uploadMedia("Second test photograph", seedImages()[1])
  const full = {
    name: `S52 Dest ${run}`, summary: "Summary one.", description: "Description one.\n\nParagraph two.", region: regions[0].id, category: categories[0].id,
    address: "Jl. Satu No. 1", latitude: -0.5333, longitude: 101.4478, hours: "08:00-17:00", fee: "Rp 5.000", facilities: "Parkir\nToilet", contact: "+62 761 1", website: "https://example.org/one", image: photo1.id,
  }
  const created = await j(admin, "POST", "/api/destinations", full)
  assert.equal(created.status, 201, JSON.stringify(created.body))
  const id = created.body.doc.id
  ids.destinations.push(id)
  let doc = await get(`/api/destinations/${id}?depth=0`)
  for (const k of Object.keys(full)) assert.deepEqual(doc[k], full[k], `created field ${k}`)

  const edit = { name: `S52 Dest Edited ${run}`, summary: "Summary two.", description: "Description two.", address: "Jl. Dua No. 2", latitude: 0.5071, longitude: 101.4478, hours: "09:00-16:00", fee: "Free", facilities: "Mushola", contact: "info@example.org", website: "https://example.org/two", image: photo2.id }
  assert.equal((await j(admin, "PATCH", `/api/destinations/${id}`, edit)).status, 200)
  doc = await get(`/api/destinations/${id}?depth=0`)
  for (const k of Object.keys(edit)) assert.deepEqual(doc[k], edit[k], `edited field ${k}`)
  await wait()
  const html = await text(`/destinations/${doc.slug}`)
  for (const t of ["Jl. Dua No. 2", "09:00-16:00", "Mushola", "info@example.org", "example.org/two", "Description two."]) assert.ok(html.includes(t), `public page shows ${t}`)
  assert.ok(html.includes(path.basename(photo2.filename, ".jpg")), "public page uses the replaced photograph")
  // replacing with empty values clears them
  assert.equal((await j(admin, "PATCH", `/api/destinations/${id}`, { address: null, fee: null, website: null })).status, 200)
  doc = await get(`/api/destinations/${id}?depth=0`)
  assert.equal(doc.address ?? null, null)
  assert.equal(doc.website ?? null, null)
  // validation
  await j(admin, "PATCH", `/api/destinations/${id}`, { latitude: null, longitude: null })
  for (const bad of [{ latitude: 95, longitude: 10 }, { latitude: 10 }, { website: "javascript:alert(1)" }, { name: "ab" }, { region: 999999 }, { image: 999999 }])
    assert.equal((await j(admin, "PATCH", `/api/destinations/${id}`, bad)).status, 400, JSON.stringify(bad))
  // an in-use photograph cannot be deleted
  assert.ok((await api(admin, "DELETE", `/api/media/${photo2.id}`)).status >= 400)
  // delete
  assert.equal((await api(admin, "DELETE", `/api/destinations/${id}`)).status, 200)
  assert.equal((await j(null, "GET", `/api/destinations/${id}`)).status, 404)
  ids.destinations.pop()
})

test("Region management, with relationship protection", async () => {
  const c = await j(admin, "POST", "/api/regions", { name: `S52 Region ${run}` })
  assert.equal(c.status, 201)
  const id = c.body.doc.id
  ids.regions.push(id)
  assert.equal((await j(admin, "PATCH", `/api/regions/${id}`, { name: `S52 Region B ${run}` })).status, 200)
  assert.equal((await get(`/api/regions/${id}`)).name, `S52 Region B ${run}`)
  assert.ok((await get(`/api/regions?where[name][like]=S52 Region B&depth=0`)).totalDocs === 1)
  assert.equal((await j(admin, "POST", "/api/regions", { name: `S52 Region B ${run}` })).status, 400, "duplicate name rejected")
  const cat = (await get("/api/categories?limit=1&depth=0")).docs[0]
  const d = await j(admin, "POST", "/api/destinations", { name: `S52 Reg Dest ${run}`, summary: "s", description: "d", region: id, category: cat.id })
  ids.destinations.push(d.body.doc.id)
  assert.equal((await api(admin, "DELETE", `/api/regions/${id}`)).status, 409, "region in use cannot be deleted")
  assert.equal((await j(admin, "GET", `/api/regions/${id}`)).status, 200)
  const other = (await get(`/api/regions?limit=1&depth=0&where[id][not_equals]=${id}`)).docs[0]
  assert.equal((await j(admin, "PATCH", `/api/destinations/${d.body.doc.id}`, { region: other.id })).status, 200)
  assert.equal((await api(admin, "DELETE", `/api/regions/${id}`)).status, 200, "unused region deleted")
  ids.regions.pop()
  assert.equal((await j(admin, "GET", `/api/regions/${id}`)).status, 404)
})

test("Category management, with relationship protection", async () => {
  const c = await j(admin, "POST", "/api/categories", { name: `S52 Category ${run}` })
  assert.equal(c.status, 201)
  const id = c.body.doc.id
  ids.categories.push(id)
  assert.equal((await j(admin, "PATCH", `/api/categories/${id}`, { name: `S52 Category B ${run}` })).status, 200)
  assert.equal((await get(`/api/categories/${id}`)).name, `S52 Category B ${run}`)
  const region = (await get("/api/regions?limit=1&depth=0")).docs[0]
  const d = await j(admin, "POST", "/api/destinations", { name: `S52 Cat Dest ${run}`, summary: "s", description: "d", region: region.id, category: id })
  ids.destinations.push(d.body.doc.id)
  assert.ok((await api(admin, "DELETE", `/api/categories/${id}`)).status >= 400, "category in use cannot be deleted")
  const other = (await get(`/api/categories?limit=1&depth=0&where[id][not_equals]=${id}`)).docs[0]
  await j(admin, "PATCH", `/api/destinations/${d.body.doc.id}`, { category: other.id })
  assert.equal((await api(admin, "DELETE", `/api/categories/${id}`)).status, 200)
  ids.categories.pop()
})

test("Things to Do: create, edit, assign destinations, public pages, delete", async () => {
  const c = await j(admin, "POST", "/api/activities", { name: `S52 Activity ${run}`, summary: "An activity summary for the test." })
  assert.equal(c.status, 201, JSON.stringify(c.body))
  const act = c.body.doc
  ids.activities.push(act.id)
  assert.equal((await j(admin, "PATCH", `/api/activities/${act.id}`, { summary: "Edited activity summary." })).status, 200)
  const region = (await get("/api/regions?limit=1&depth=0")).docs[0]
  const cat = (await get("/api/categories?limit=1&depth=0")).docs[0]
  const d = await j(admin, "POST", "/api/destinations", { name: `S52 Act Dest ${run}`, summary: "s", description: "d", region: region.id, category: cat.id, activities: [act.id] })
  assert.equal(d.status, 201)
  ids.destinations.push(d.body.doc.id)
  await wait()
  const page = await text(`/things-to-do/${act.slug}`)
  assert.ok(page.includes(`S52 Act Dest ${run}`), "destination appears on the activity page")
  assert.ok((await text(`/destinations/${d.body.doc.slug}`)).includes(`S52 Activity ${run}`), "activity appears on the destination page")
  assert.ok((await api(admin, "DELETE", `/api/activities/${act.id}`)).status >= 400, "activity in use cannot be deleted")
  await j(admin, "PATCH", `/api/destinations/${d.body.doc.id}`, { activities: [] })
  assert.equal((await api(admin, "DELETE", `/api/activities/${act.id}`)).status, 200)
  ids.activities.pop()
})

test("Stories: validation, create, edit, public page, delete; Posts: publish and unpublish", async () => {
  const photo = await uploadMedia("Story photo", seedImages()[2])
  const story = { title: `Cerita S52 ${run}`, summary: "Ringkasan cerita uji yang cukup panjang untuk memenuhi batas minimum enam puluh karakter.", category: "culture", image: photo.id, originalTitle: "Original article title", sourceName: "Test Source", sourceUrl: `https://example.org/s52-${run}`, publishedOn: "2026-01-05T00:00:00.000Z" }
  assert.equal((await j(admin, "POST", "/api/stories", { ...story, summary: "too short" })).status, 400)
  assert.equal((await j(admin, "POST", "/api/stories", { ...story, sourceUrl: "ftp://x" })).status, 400)
  const c = await j(admin, "POST", "/api/stories", story)
  assert.equal(c.status, 201, JSON.stringify(c.body))
  ids.stories.push(c.body.doc.id)
  assert.equal((await j(admin, "POST", "/api/stories", { ...story, title: `Duplicate ${run}` })).status, 400, "an article can be added once")
  assert.equal((await j(admin, "PATCH", `/api/stories/${c.body.doc.id}`, { title: `Cerita S52 diubah ${run}` })).status, 200)
  await wait()
  assert.ok((await text("/stories")).includes(`Cerita S52 diubah ${run}`), "public Stories page shows the edit")
  assert.equal((await api(admin, "DELETE", `/api/stories/${c.body.doc.id}`)).status, 200)
  ids.stories.pop()
  await wait()
  assert.ok(!(await text("/stories")).includes(`Cerita S52 diubah ${run}`))

  // Posts support draft/publish
  const p = await j(admin, "POST", "/api/posts", { title: `Post S52 ${run}`, _status: "draft" })
  assert.equal(p.status, 201, JSON.stringify(p.body))
  ids.posts.push(p.body.doc.id)
  assert.equal((await j(null, "GET", `/api/posts/${p.body.doc.id}`)).status, 404, "draft is private")
  assert.equal((await j(admin, "PATCH", `/api/posts/${p.body.doc.id}`, { _status: "published" })).status, 200)
  assert.equal((await j(null, "GET", `/api/posts/${p.body.doc.id}`)).status, 200, "published is public")
  assert.equal((await j(admin, "PATCH", `/api/posts/${p.body.doc.id}`, { _status: "draft" })).status, 200)
  assert.equal((await j(null, "GET", `/api/posts/${p.body.doc.id}`)).status, 404, "unpublished again")
})

test("Homepage management: text and photography, public homepage, restore", async () => {
  const original = await get("/api/globals/home?depth=0")
  const photo = await uploadMedia("Homepage test photo", seedImages()[3])
  const highlights = original.highlights.map(({ id, ...h }) => ({ ...h }))
  const changed = highlights.map((h, i) => (i === 0 ? { ...h, place: `S52 Place ${run}` } : h))
  try {
    const r = await j(admin, "POST", "/api/globals/home", { hero: photo.id, highlights: changed })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    await wait()
    const html = await text("/")
    assert.ok(html.includes(`S52 Place ${run}`), "homepage shows the new highlight text")
    assert.ok(html.includes(path.basename(photo.filename, ".jpg")), "homepage shows the new hero photograph")
    assert.equal((await get("/api/globals/home?depth=0")).hero, photo.id, "persisted")
  } finally {
    const r = await j(admin, "POST", "/api/globals/home", { hero: original.hero, highlights })
    assert.equal(r.status, 200)
  }
  await wait()
  const html = await text("/")
  assert.ok(!html.includes(`S52 Place ${run}`), "homepage restored")
})

test("Media management: upload, view, replace file, relationships, local storage", async () => {
  const m = await uploadMedia("Media test", seedImages()[4])
  assert.ok(fs.existsSync(path.join(mediaDir, m.filename)), "file exists on local storage")
  assert.equal((await call(m.url)).status, 200)
  assert.ok((await get(`/api/media?where[alt][equals]=Media test&depth=0`)).docs.some((d) => d.id === m.id), "listed")
  // replace the file of an existing media record
  const r = await call(`/api/media/${m.id}`, { method: "PATCH", headers: { Cookie: admin }, body: uploadForm(seedImage(seedImages()[5]), `s52-${run}-replacement.jpg`, { alt: "Media test replaced" }) })
  assert.equal(r.status, 200, await r.clone().text())
  const replaced = (await r.json()).doc
  assert.notEqual(replaced.filename, m.filename)
  assert.ok(fs.existsSync(path.join(mediaDir, replaced.filename)), "replacement file exists")
  assert.equal((await call(replaced.url)).status, 200)
  // relationships: used by a destination -> cannot be deleted; unused -> deleted with its file
  const region = (await get("/api/regions?limit=1&depth=0")).docs[0]
  const cat = (await get("/api/categories?limit=1&depth=0")).docs[0]
  const d = await j(admin, "POST", "/api/destinations", { name: `S52 Media Dest ${run}`, summary: "s", description: "d", region: region.id, category: cat.id, image: m.id, gallery: [{ image: m.id, caption: "c" }] })
  assert.equal(d.status, 201, JSON.stringify(d.body))
  ids.destinations.push(d.body.doc.id)
  assert.equal((await get(`/api/destinations/${d.body.doc.id}?depth=1`)).image.id, m.id)
  assert.ok((await api(admin, "DELETE", `/api/media/${m.id}`)).status >= 400, "in-use image protected (image + gallery)")
  await j(admin, "PATCH", `/api/destinations/${d.body.doc.id}`, { image: null })
  assert.ok((await api(admin, "DELETE", `/api/media/${m.id}`)).status >= 400, "still protected by its gallery use")
  await j(admin, "PATCH", `/api/destinations/${d.body.doc.id}`, { gallery: [] })
  const del = await api(admin, "DELETE", `/api/media/${m.id}`)
  assert.equal(del.status, 200)
  ids.media = ids.media.filter((x) => x !== m.id)
  assert.ok(!fs.existsSync(path.join(mediaDir, replaced.filename)), "file removed from local storage")
})

test("Administrator management: create, assign, reassign, deactivate, reactivate, permissions", async () => {
  const dests = (await get("/api/destinations?limit=3&depth=0&sort=name")).docs
  const email = `s52-admin-${run}@example.test`
  const c = await j(admin, "POST", "/api/destination-admins", { name: "S52 Manager", email, password: "Manager12345!", status: "active", assignedDestinations: [dests[0].id] })
  assert.equal(c.status, 201, JSON.stringify(c.body))
  const id = c.body.doc.id
  ids.admins.push(id)
  assert.ok(!JSON.stringify(c.body).match(/"(hash|salt)"/), "no password material in the response")
  assert.ok(!JSON.stringify(await get(`/api/destination-admins/${id}`)).match(/"(hash|salt)"/))
  assert.equal((await j(admin, "POST", "/api/destination-admins", { name: "Dup", email, password: "Manager12345!" })).status, 400, "duplicate email rejected")
  assert.equal((await j(admin, "POST", "/api/destination-admins", { name: "Weak", email: `weak-${run}@example.test`, password: "" })).status, 400)
  assert.equal((await destLogin(email, "Manager12345!")).status, 200)
  assert.equal((await j(admin, "PATCH", `/api/destination-admins/${id}`, { assignedDestinations: [dests[1].id, dests[2].id] })).status, 200)
  assert.deepEqual((await get(`/api/destination-admins/${id}?depth=0`)).assignedDestinations.sort(), [dests[1].id, dests[2].id].sort())
  const session = (await destLogin(email, "Manager12345!")).cookie
  const denied = await j(session, "POST", "/manage/api/submissions", { type: "update", destinationId: dests[0].id })
  assert.equal(denied.status, 422, "the removed assignment takes effect at once")
  assert.equal((await j(admin, "PATCH", `/api/destination-admins/${id}`, { status: "suspended" })).status, 200)
  assert.equal((await destLogin(email, "Manager12345!")).status, 403)
  assert.equal((await j(session, "POST", "/manage/api/submissions", { type: "update", destinationId: dests[1].id })).status, 401, "existing session ends")
  assert.equal((await j(admin, "PATCH", `/api/destination-admins/${id}`, { status: "active" })).status, 200)
  assert.equal((await destLogin(email, "Manager12345!")).status, 200)
  // account permissions as reported by Payload for that account
  const rest = await restLogin(email, "Manager12345!")
  const access = await j(rest, "GET", "/api/access")
  const perms = access.body.collections
  for (const slug of ["destinations", "regions", "categories", "activities", "stories", "media", "admins", "destination-admins"])
    assert.ok(!perms[slug]?.create && !perms[slug]?.delete, `${slug}: no create/delete`)
  assert.ok(perms["destination-submissions"].read, "may read submissions")
  assert.ok(!perms["destination-submissions"].create, "cannot create submissions through REST")
})

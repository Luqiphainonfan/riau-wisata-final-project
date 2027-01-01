// Sprint 5.2 Phase 2/4: the provisioned demonstration account (Candi Muara Takus), exercised through the real
// endpoints. Everything it creates is removed; the published Muara Takus record is never changed (its edits are
// rejected), and the demo account itself is left exactly as provisioned.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import { adminLogin, api, call, destLogin, j, restLogin, run, seedImage, seedImages, sleep, text } from "./_helpers.mjs"

const email = process.env.TEST_DEMO_EMAIL || "manager.muara@wisatariau.local"
const password = process.env.TEST_DEMO_PASSWORD || "RiauManager123!"
let admin, M, Mrest, muara, other
const created = { destinations: [] }

const photo = async (cookie, alt = "Demo photograph of the temple ruins") => {
  const form = new FormData()
  form.set("file", new File([seedImage(seedImages()[0])], "demo-photo.jpg", { type: "image/jpeg" }))
  form.set("alt", alt)
  form.set("credit", "Photo: Demo, shared with permission")
  form.set("rights", "true")
  const r = await call("/manage/api/photos", { method: "POST", headers: { Cookie: cookie }, body: form })
  return { status: r.status, body: await r.json() }
}

before(async () => {
  admin = await adminLogin()
  const login = await destLogin(email, password)
  assert.equal(login.status, 200, "the demo account signs in with the documented credentials")
  M = login.cookie
  Mrest = await restLogin(email, password)
  muara = (await (await api(admin, "GET", "/api/destinations?where[slug][equals]=candi-muara-takus&depth=0")).json()).docs[0]
  other = (await (await api(admin, "GET", `/api/destinations?where[slug][not_equals]=candi-muara-takus&limit=1&depth=0`)).json()).docs[0]
  assert.ok(muara && other)
  // start from a clean slate for this account's open submissions
  const subs = await (await api(admin, "GET", `/api/destination-submissions?where[status][in]=draft,pending&limit=100&depth=0`)).json()
  for (const s of subs.docs) await api(admin, "DELETE", `/api/destination-submissions/${s.id}`)
})
after(async () => {
  for (const id of created.destinations) await api(admin, "DELETE", `/api/destinations/${id}`)
  const demo = (await (await api(admin, "GET", `/api/destination-admins?where[email][equals]=${email}&depth=0`)).json()).docs[0]
  const subs = await (await api(admin, "GET", `/api/destination-submissions?where[submittedBy][equals]=${demo.id}&limit=200&depth=0`)).json()
  for (const s of subs.docs) await api(admin, "DELETE", `/api/destination-submissions/${s.id}`)
  const photos = await (await api(admin, "GET", `/api/submission-photos?where[owner][equals]=${demo.id}&limit=200&depth=0`)).json()
  for (const p of photos.docs) await api(admin, "DELETE", `/api/submission-photos/${p.id}`)
  // restore the assignment if a test changed it
  await api(admin, "PATCH", `/api/destination-admins/${demo.id}`, { assignedDestinations: [muara.id], status: "active" })
})

test("the demo account is a real, hashed, correctly assigned destination administrator", async () => {
  const demo = (await (await api(admin, "GET", `/api/destination-admins?where[email][equals]=${email}&depth=0`)).json()).docs[0]
  assert.equal(demo.name, "Demo Destination Manager")
  assert.equal(demo.status, "active")
  assert.deepEqual(demo.assignedDestinations, [muara.id])
  assert.ok(!JSON.stringify(demo).includes(password) && !("hash" in demo), "no password material is exposed")
  const count = await (await api(admin, "GET", `/api/destination-admins?where[email][equals]=${email}&depth=0`)).json()
  assert.equal(count.totalDocs, 1, "exactly one such account")
  assert.equal((await destLogin(email, "wrong-password")).status, 401)
  // The restricted dashboard
  const home = await text("/manage", M)
  assert.ok(home.includes("Demo") && home.includes("Assigned destinations"))
  assert.ok((await text("/manage/destinations", M)).includes(muara.name), "assigned destination listed")
  assert.ok(!(await text("/manage/destinations", M)).includes(other.name), "unrelated destination not listed")
})

test("edit an assigned destination with a photograph; track the status; read feedback; revise and resubmit", async () => {
  const up = await photo(M)
  assert.equal(up.status, 201, JSON.stringify(up.body))
  const start = await j(M, "POST", "/manage/api/submissions", { type: "update", destinationId: muara.id })
  assert.equal(start.status, 201)
  const id = start.body.id
  const base = (await j(admin, "GET", `/api/destination-submissions/${id}?depth=0`)).body.baseSnapshot
  const proposed = { ...base, address: "Muara Takus, Kampar", hours: "08:00-17:00", fee: "Rp 10.000", facilities: "Parkir\nToilet", contact: "+62 761 000", website: "https://example.org/muara", latitude: 0.3283, longitude: 100.6406, gallery: [{ photo: { upload: up.body.id }, caption: "Ruins" }] }
  const sent = await j(M, "PATCH", `/manage/api/submissions/${id}`, { proposed, submit: true })
  assert.equal(sent.status, 200, JSON.stringify(sent.body))
  assert.equal(sent.body.status, "pending")
  // pending status is visible in the portal; the published record has not changed
  assert.ok((await text("/manage/submissions?status=pending", M)).includes("Pending approval"))
  const live = (await (await api(admin, "GET", `/api/destinations/${muara.id}?depth=0`)).json())
  assert.ok(live.address !== "Muara Takus, Kampar" && live.website !== "https://example.org/muara", "published data unchanged while pending")
  // The Main Administrator sees a comparison page with the proposed values
  const compare = await text(`/manage/submissions/${id}`, admin)
  assert.ok(compare.includes("Compare changes") && compare.includes("Muara Takus, Kampar") && compare.includes("Approve"))
  // reject, read the reason, revise, resubmit
  assert.equal((await j(admin, "POST", `/manage/api/submissions/${id}/review`, { decision: "reject", note: "Please confirm the ticket price." })).status, 200)
  const view = await text(`/manage/submissions/${id}`, M)
  assert.ok(view.includes("Please confirm the ticket price."), "the rejection reason is readable")
  assert.ok((await text("/manage/submissions?status=rejected", M)).includes("Rejected"))
  const revised = await j(M, "PATCH", `/manage/api/submissions/${id}`, { proposed: { ...proposed, fee: "Rp 15.000" }, submit: true })
  assert.equal(revised.body.status, "pending", JSON.stringify(revised.body))
  // cannot self-approve through any route
  assert.equal((await j(M, "POST", `/manage/api/submissions/${id}/review`, { decision: "approve" })).status, 403)
  assert.equal((await j(Mrest, "PATCH", `/api/destination-submissions/${id}`, { status: "approved" })).status, 403)
  assert.equal((await j(admin, "POST", `/manage/api/submissions/${id}/review`, { decision: "reject", note: "Closing the demo test." })).status, 200)
})

test("a new destination is submitted, approved and then visible with the approved history; deletion needs approval", async () => {
  const up = await photo(M, "Demo photograph for a new place")
  const region = muara.region, category = muara.category
  const name = `S52 Demo New ${run}`
  const proposed = { name, summary: "Demo summary.", description: "Demo description.", region, category, address: "", latitude: null, longitude: null, hours: "", fee: "", facilities: "", contact: "", website: "", activities: [], image: { upload: up.body.id }, gallery: [] }
  const made = await j(M, "POST", "/manage/api/submissions", { type: "create", proposed, submit: true })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  const found = async () => (await (await api(null, "GET", `/api/destinations?where[name][equals]=${encodeURIComponent(name)}&depth=0`)).json()).totalDocs
  assert.equal(await found(), 0, "not public while pending")
  const review = await j(admin, "POST", `/manage/api/submissions/${made.body.id}/review`, { decision: "approve", assignToSubmitter: true })
  assert.equal(review.status, 200, JSON.stringify(review.body))
  created.destinations.push(review.body.destinationId)
  assert.equal(await found(), 1)
  assert.ok((await text("/manage/submissions?status=approved", M)).includes(name), "approved submissions are listed")
  // deletion request for the destination it now manages
  const del = await j(M, "POST", "/manage/api/submissions", { type: "delete", destinationId: review.body.destinationId, deleteReason: "Demo clean-up after the test." })
  assert.equal(del.status, 201, JSON.stringify(del.body))
  assert.equal((await api(Mrest, "DELETE", `/api/destinations/${review.body.destinationId}`)).status, 403)
  assert.equal(await found(), 1, "still public until approved")
  assert.ok((await text("/manage/submissions?status=pending", M)).includes(name))
  assert.equal((await j(admin, "POST", `/manage/api/submissions/${del.body.id}/review`, { decision: "approve" })).status, 200)
  assert.equal(await found(), 0, "deleted only after the Main Administrator approved")
  created.destinations = []
})

test("the demo account cannot reach anything outside its assignment", async () => {
  // unrelated destination
  assert.equal((await j(M, "POST", "/manage/api/submissions", { type: "update", destinationId: other.id })).status, 422)
  assert.equal((await j(M, "POST", "/manage/api/submissions", { type: "delete", destinationId: other.id, deleteReason: "Should not be allowed at all." })).status, 422)
  assert.equal((await call(`/manage/submissions/new?destination=${other.id}`, { headers: { Cookie: M } })).status, 307, "the edit page redirects away")
  // another administrator's data, categories, regions, assignments
  const probes = [
    ["PATCH", `/api/destinations/${muara.id}`, { summary: "Hacked" }],
    ["PATCH", `/api/destinations/${other.id}`, { summary: "Hacked" }],
    ["POST", "/api/regions", { name: `Hack ${run}` }],
    ["POST", "/api/categories", { name: `Hack ${run}` }],
    ["POST", "/api/activities", { name: `Hack ${run}`, summary: "x" }],
    ["POST", "/api/stories", { title: "x" }],
    ["POST", "/api/globals/home", { highlights: [] }],
    ["POST", "/api/media", undefined],
    ["POST", "/api/destination-admins", { name: "Evil", email: `evil-${run}@example.test`, password: "Evil12345678!" }],
    ["GET", "/api/admins", undefined],
  ]
  for (const [method, p, body] of probes) {
    const r = await api(Mrest, method, p, body)
    assert.ok([400, 401, 403, 404].includes(r.status), `${method} ${p} -> ${r.status}`)
  }
  const demo = (await (await api(admin, "GET", `/api/destination-admins?where[email][equals]=${email}&depth=0`)).json()).docs[0]
  await api(Mrest, "PATCH", `/api/destination-admins/${demo.id}`, { assignedDestinations: [muara.id, other.id], status: "active" })
  assert.deepEqual((await (await api(admin, "GET", `/api/destination-admins/${demo.id}?depth=0`)).json()).assignedDestinations, [muara.id], "cannot change its own assignments")
  // Main Administrator functionality is closed
  assert.equal((await j(M, "POST", "/manage/api/submissions/1/review", { decision: "approve" })).status, 403)
  const admins = await j(Mrest, "GET", "/api/destination-admins?depth=0")
  assert.equal(admins.body.totalDocs, 1, "only its own account is visible")
  const dash = await text("/manage", M)
  assert.ok(!dash.includes("Destination administrators</span>") && !dash.includes("/admin/collections/regions"), "no Main Administrator navigation")
})

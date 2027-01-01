// Sprint 5: multi-level administration and the approval workflow, tested over real HTTP.
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD (a Main Administrator).
// The test creates its own destination administrators, destinations and submissions and removes them afterwards.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

const base = process.env.TEST_BASE_URL
const adminEmail = process.env.TEST_ADMIN_EMAIL
const adminPassword = process.env.TEST_ADMIN_PASSWORD
if (!base || !adminEmail || !adminPassword) throw new Error("Set TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD.")

const run = Date.now().toString(36)
const json = { "Content-Type": "application/json" }
const call = (p, init = {}) => fetch(new URL(p, base), { redirect: "manual", ...init })
const cookieFrom = (response, name) => {
  const raw = response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))
  return raw ? raw.split(";")[0] : null
}
const api = (cookie, method, p, body) => call(p, { method, headers: { ...json, ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
const manage = async (cookie, method, p, body) => {
  const response = await api(cookie, method, p, body)
  return { status: response.status, body: await response.json().catch(() => ({})) }
}

let admin // CMS cookie (payload-token) of the Main Administrator
const created = { admins: [], destinations: [], media: [] }
const ids = {}
let A, B // dest-session cookies
let Arest // payload-token cookie of A obtained through the REST login

const adminLogin = async () => {
  const r = await api(null, "POST", "/api/admins/login", { email: adminEmail, password: adminPassword })
  assert.equal(r.status, 200)
  return cookieFrom(r, "payload-token")
}
const destLogin = async (email, password) => {
  const r = await api(null, "POST", "/manage/api/login", { email, password })
  return { status: r.status, cookie: cookieFrom(r, "dest-session"), body: await r.json().catch(() => ({})) }
}
const validBody = (name, extra = {}) => ({
  name, summary: `${name} summary text.`, description: `${name} full description.\n\nSecond paragraph.`,
  region: ids.region, category: ids.category, ...extra,
})

before(async () => {
  admin = await adminLogin()
  const regions = await (await call("/api/regions?limit=1&depth=0")).json()
  const categories = await (await call("/api/categories?limit=1&depth=0")).json()
  ids.region = regions.docs[0].id
  ids.category = categories.docs[0].id
  // Two destinations to manage and one that nobody is assigned to.
  for (const key of ["x", "y", "z"]) {
    const r = await api(admin, "POST", "/api/destinations", { name: `S5 ${key.toUpperCase()} ${run}`, summary: "Original summary.", description: "Original description.", region: ids.region, category: ids.category })
    assert.equal(r.status, 201, `create ${key}`)
    const doc = (await r.json()).doc
    ids[key] = doc.id
    created.destinations.push(doc.id)
  }
  for (const [key, dest] of [["a", ids.x], ["b", ids.y]]) {
    const r = await api(admin, "POST", "/api/destination-admins", { name: `Tester ${key.toUpperCase()}`, email: `s5-${key}-${run}@example.test`, password: "Tester12345!", status: "active", assignedDestinations: [dest] })
    assert.equal(r.status, 201, `create dest admin ${key}: ${await r.clone().text()}`)
    const doc = (await r.json()).doc
    ids[key] = doc.id
    created.admins.push(doc.id)
  }
  A = (await destLogin(`s5-a-${run}@example.test`, "Tester12345!")).cookie
  B = (await destLogin(`s5-b-${run}@example.test`, "Tester12345!")).cookie
  assert.ok(A && B, "destination administrators can sign in")
  const rest = await api(null, "POST", "/api/destination-admins/login", { email: `s5-a-${run}@example.test`, password: "Tester12345!" })
  Arest = cookieFrom(rest, "payload-token")
})

after(async () => {
  for (const id of created.destinations) await api(admin, "DELETE", `/api/destinations/${id}`)
  const subs = await (await api(admin, "GET", "/api/destination-submissions?limit=200&depth=0")).json()
  for (const s of subs.docs ?? []) if (created.admins.includes(typeof s.submittedBy === "object" ? s.submittedBy.id : s.submittedBy)) await api(admin, "DELETE", `/api/destination-submissions/${s.id}`)
  for (const id of created.admins) {
    const photos = await (await api(admin, "GET", `/api/submission-photos?where[owner][equals]=${id}&limit=100&depth=0`)).json()
    for (const p of photos.docs ?? []) await api(admin, "DELETE", `/api/submission-photos/${p.id}`)
    await api(admin, "DELETE", `/api/destination-admins/${id}`)
  }
  for (const id of created.media) await api(admin, "DELETE", `/api/media/${id}`)
})

test("anonymous visitors cannot read or write any management data", async () => {
  for (const p of ["/api/destination-submissions", "/api/destination-admins", "/api/submission-photos", "/api/folders", "/api/tags"]) {
    assert.ok([401, 403].includes((await call(p)).status), `${p} is private`)
  }
  assert.equal((await manage(null, "POST", "/manage/api/submissions", { type: "create" })).status, 401)
  assert.equal((await manage(null, "POST", "/manage/api/submissions/1/review", { decision: "approve" })).status, 401)
  const page = await call("/manage")
  assert.equal(page.status, 307)
  assert.match(page.headers.get("location"), /\/manage\/login/)
})

test("there is no public registration for destination administrators", async () => {
  const body = { name: "Intruder", email: `intruder-${run}@example.test`, password: "Intruder12345!" }
  assert.ok([401, 403].includes((await api(null, "POST", "/api/destination-admins", body)).status))
  assert.notEqual((await api(null, "POST", "/api/destination-admins/first-register", body)).status, 200)
  // Not even a signed-in destination administrator can create accounts or promote themselves.
  assert.equal((await api(Arest, "POST", "/api/destination-admins", body)).status, 403)
  assert.equal((await api(Arest, "POST", "/api/admins", { email: body.email, password: body.password })).status, 403)
  const list = await (await api(admin, "GET", `/api/destination-admins?where[email][equals]=intruder-${run}@example.test`)).json()
  assert.equal(list.totalDocs, 0)
})

test("login failures are generic and suspended accounts are locked out", async () => {
  const wrong = await destLogin(`s5-a-${run}@example.test`, "nope-nope-nope")
  const unknown = await destLogin(`nobody-${run}@example.test`, "nope-nope-nope")
  assert.equal(wrong.status, 401)
  assert.equal(unknown.status, 401)
  assert.equal(wrong.body.error, unknown.body.error)
  assert.equal(wrong.cookie, null)
  // A suspended account stops working immediately, including an already issued session.
  const c = await api(admin, "POST", "/api/destination-admins", { name: "Suspended", email: `s5-s-${run}@example.test`, password: "Tester12345!", status: "active" })
  const id = (await c.json()).doc.id
  created.admins.push(id)
  const session = (await destLogin(`s5-s-${run}@example.test`, "Tester12345!")).cookie
  assert.ok(session)
  assert.equal((await manage(session, "POST", "/manage/api/submissions", { type: "create", proposed: validBody("Suspended probe") })).status, 201)
  assert.equal((await api(admin, "PATCH", `/api/destination-admins/${id}`, { status: "suspended" })).status, 200)
  assert.equal((await manage(session, "POST", "/manage/api/submissions", { type: "create", proposed: validBody("Suspended probe 2") })).status, 401)
  assert.equal((await destLogin(`s5-s-${run}@example.test`, "Tester12345!")).status, 403)
})

test("a destination administrator has no direct write access to published content", async () => {
  const forbidden = [
    ["POST", "/api/destinations", { name: "Hack", summary: "x", description: "x", region: ids.region, category: ids.category }],
    ["PATCH", `/api/destinations/${ids.x}`, { summary: "Hacked" }],
    ["DELETE", `/api/destinations/${ids.x}`],
    ["POST", "/api/regions", { name: `Hack region ${run}` }],
    ["POST", "/api/categories", { name: `Hack category ${run}` }],
    ["POST", "/api/activities", { name: `Hack activity ${run}`, summary: "x" }],
    ["POST", "/api/stories", { title: "Hack" }],
    ["POST", "/api/posts", { title: "Hack" }],
    ["POST", "/api/globals/home", { highlights: [] }],
    ["POST", "/api/media", undefined],
    ["POST", "/api/folders", { name: "Hack" }],
    ["POST", "/api/tags", { name: "Hack" }],
    ["POST", "/api/destination-submissions", { type: "create", status: "approved", proposed: {} }],
    ["GET", "/api/admins"],
    ["PATCH", `/api/destination-admins/${ids.b}`, { name: "Hijacked" }],
    ["DELETE", `/api/destination-admins/${ids.b}`],
  ]
  for (const [method, p, body] of forbidden) {
    const r = await api(Arest, method, p, body)
    assert.ok([400, 401, 403, 404].includes(r.status) && r.status !== 200 && r.status !== 201, `${method} ${p} -> ${r.status}`)
  }
  const unchanged = await (await call(`/api/destinations/${ids.x}?depth=0`)).json()
  assert.equal(unchanged.summary, "Original summary.")
  // Cannot read other administrators.
  const list = await (await api(Arest, "GET", "/api/destination-admins?depth=0")).json()
  assert.deepEqual(list.docs.map((d) => d.id), [ids.a])
  // Cannot change their own status or assignments.
  await api(Arest, "PATCH", `/api/destination-admins/${ids.a}`, { assignedDestinations: [ids.x, ids.y, ids.z], status: "active", name: "Tester A (renamed)" })
  const me = await (await api(admin, "GET", `/api/destination-admins/${ids.a}?depth=0`)).json()
  assert.deepEqual(me.assignedDestinations, [ids.x])
  // They cannot open the Payload Admin API as a CMS user either.
  assert.equal((await manage(Arest, "GET", "/api/admins/me")).body.user, null)
})

let sub // update submission id
test("update workflow: validation, ownership and a protected published record", async () => {
  // Not assigned
  const denied = await manage(A, "POST", "/manage/api/submissions", { type: "update", destinationId: ids.z })
  assert.equal(denied.status, 422)
  assert.match(denied.body.error, /not assigned/i)
  const other = await manage(A, "POST", "/manage/api/submissions", { type: "update", destinationId: ids.y })
  assert.equal(other.status, 422)
  // Invalid coordinates and website
  const start = await manage(A, "POST", "/manage/api/submissions", { type: "update", destinationId: ids.x })
  assert.equal(start.status, 201)
  sub = start.body.id
  const bad = await manage(A, "PATCH", `/manage/api/submissions/${sub}`, { proposed: validBody(`S5 X ${run}`, { latitude: 120, longitude: 101, website: "javascript:alert(1)" }) })
  assert.equal(bad.status, 422)
  assert.ok(bad.body.fieldErrors.latitude && bad.body.fieldErrors.website)
  const half = await manage(A, "PATCH", `/manage/api/submissions/${sub}`, { proposed: validBody(`S5 X ${run}`, { latitude: 0.5 }) })
  assert.ok(half.body.fieldErrors.longitude, "both coordinates are required together")
  const text = await manage(A, "PATCH", `/manage/api/submissions/${sub}`, { proposed: validBody(`S5 X ${run}`, { latitude: "12abc", longitude: 101 }) })
  assert.ok(text.body.fieldErrors.latitude)
  // Nothing changed -> cannot submit
  const same = await manage(A, "PATCH", `/manage/api/submissions/${sub}`, { submit: true })
  assert.equal(same.status, 422)
  // A real change, submitted
  const edit = { proposed: validBody(`S5 X ${run}`, { summary: "Proposed summary.", latitude: 0.5071, longitude: 101.4478, website: "https://example.org", hours: "Daily 08:00-17:00" }), submit: true }
  const sent = await manage(A, "PATCH", `/manage/api/submissions/${sub}`, edit)
  assert.equal(sent.status, 200, JSON.stringify(sent.body))
  assert.equal(sent.body.status, "pending")
  // The published record is untouched while the edit is pending
  const live = await (await call(`/api/destinations/${ids.x}?depth=0`)).json()
  assert.equal(live.summary, "Original summary.")
  assert.equal(live.latitude ?? null, null)
  // A pending submission cannot be edited
  assert.equal((await manage(A, "PATCH", `/manage/api/submissions/${sub}`, { proposed: validBody("x") })).status, 422)
  // Another administrator cannot see, change or withdraw it
  assert.equal((await manage(B, "PATCH", `/manage/api/submissions/${sub}`, { proposed: validBody("x") })).status, 422)
  assert.equal((await manage(B, "POST", `/manage/api/submissions/${sub}/withdraw`)).status, 422)
  assert.equal((await manage(B, "DELETE", `/manage/api/submissions/${sub}`)).status, 422)
  const bList = await (await api(null, "GET", "/api/destination-admins/me")).json()
  assert.equal(bList.user, null)
  // Only one open submission per destination
  assert.equal((await manage(A, "POST", "/manage/api/submissions", { type: "update", destinationId: ids.x })).status, 422)
})

test("self-approval and unauthorised review are impossible", async () => {
  assert.equal((await manage(A, "POST", `/manage/api/submissions/${sub}/review`, { decision: "approve" })).status, 403)
  assert.equal((await manage(B, "POST", `/manage/api/submissions/${sub}/review`, { decision: "approve" })).status, 403)
  // Forging status through the CMS REST API is denied as well.
  assert.equal((await api(Arest, "PATCH", `/api/destination-submissions/${sub}`, { status: "approved" })).status, 403)
  assert.equal((await api(admin, "PATCH", `/api/destination-submissions/${sub}`, { status: "approved" })).status, 403, "even the Main Administrator reviews through the review service")
  const live = await (await call(`/api/destinations/${ids.x}?depth=0`)).json()
  assert.equal(live.summary, "Original summary.")
})

test("rejection needs a reason, the administrator reads it and can resubmit", async () => {
  const noReason = await manage(admin, "POST", `/manage/api/submissions/${sub}/review`, { decision: "reject" })
  assert.equal(noReason.status, 422)
  assert.equal((await manage(admin, "POST", `/manage/api/submissions/${sub}/review`, { decision: "reject", note: "no" })).status, 422)
  const rejected = await manage(admin, "POST", `/manage/api/submissions/${sub}/review`, { decision: "reject", note: "Please add a source for the opening hours." })
  assert.equal(rejected.status, 200)
  const mine = await (await api(Arest, "GET", `/api/destination-submissions/${sub}?depth=0`)).json()
  assert.equal(mine.status, "rejected")
  assert.equal(mine.reviewNote, "Please add a source for the opening hours.")
  const live = await (await call(`/api/destinations/${ids.x}?depth=0`)).json()
  assert.equal(live.summary, "Original summary.", "rejection leaves the published record unchanged")
  // It cannot be reviewed twice
  assert.equal((await manage(admin, "POST", `/manage/api/submissions/${sub}/review`, { decision: "approve" })).status, 422)
  // Revise (rejected -> draft) and resubmit
  const revised = { proposed: validBody(`S5 X ${run}`, { summary: "Proposed summary, revised.", latitude: 0.5071, longitude: 101.4478, website: "https://example.org", hours: "Daily 08:00-17:00 (official sign)" }), submit: true }
  const again = await manage(A, "PATCH", `/manage/api/submissions/${sub}`, revised)
  assert.equal(again.status, 200, JSON.stringify(again.body))
  assert.equal(again.body.status, "pending")
})

test("approval publishes only the changed fields and records the history", async () => {
  // A concurrent approved change to a field the administrator did not touch must survive.
  assert.equal((await api(admin, "PATCH", `/api/destinations/${ids.x}`, { fee: "Rp 5.000" })).status, 200)
  const approved = await manage(admin, "POST", `/manage/api/submissions/${sub}/review`, { decision: "approve", note: "Verified." })
  assert.equal(approved.status, 200, JSON.stringify(approved.body))
  const live = await (await call(`/api/destinations/${ids.x}?depth=0`)).json()
  assert.equal(live.summary, "Proposed summary, revised.")
  assert.equal(live.latitude, 0.5071)
  assert.equal(live.hours, "Daily 08:00-17:00 (official sign)")
  assert.equal(live.fee, "Rp 5.000", "fields outside the proposal are not overwritten")
  const doc = await (await api(admin, "GET", `/api/destination-submissions/${sub}?depth=0`)).json()
  assert.equal(doc.status, "approved")
  assert.deepEqual(doc.history.map((h) => h.action), ["created", "submitted", "rejected", "resubmitted", "approved"])
  // An approved submission is closed to its author.
  assert.equal((await manage(A, "PATCH", `/manage/api/submissions/${sub}`, { proposed: validBody("x") })).status, 422)
})

test("a new destination stays invisible until approved, and its photo stays private", async () => {
  const dir = path.resolve("seed/media")
  const file = fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).map((f) => ({ f, s: fs.statSync(path.join(dir, f)).size })).filter((x) => x.s < 4_500_000).sort((a, b) => a.s - b.s)[0].f
  const form = new FormData()
  form.set("file", new File([fs.readFileSync(path.join(dir, file))], "s5-photo.jpg", { type: "image/jpeg" }))
  form.set("alt", "A test photograph of the new place")
  form.set("credit", "Photo: Test suite, shared with permission")
  form.set("rights", "true")
  const noRights = new FormData()
  noRights.set("file", form.get("file"))
  noRights.set("alt", "A test photograph of the new place")
  assert.equal((await call("/manage/api/photos", { method: "POST", headers: { Cookie: A }, body: noRights })).status, 422)
  const upload = await call("/manage/api/photos", { method: "POST", headers: { Cookie: A }, body: form })
  assert.equal(upload.status, 201)
  const photo = await upload.json()
  const notAnImage = new FormData()
  notAnImage.set("file", new File(["<?php echo 1;"], "x.jpg", { type: "image/jpeg" }))
  notAnImage.set("alt", "Not an image really")
  notAnImage.set("rights", "true")
  assert.equal((await call("/manage/api/photos", { method: "POST", headers: { Cookie: A }, body: notAnImage })).status, 422)

  const name = `S5 New Place ${run}`
  const missingPhoto = await manage(A, "POST", "/manage/api/submissions", { type: "create", proposed: validBody(name), submit: true })
  assert.equal(missingPhoto.status, 422)
  assert.ok(missingPhoto.body.fieldErrors.image)
  const made = await manage(A, "POST", "/manage/api/submissions", { type: "create", proposed: validBody(name, { image: { upload: photo.id }, address: "Jl. Test 1" }), submit: true })
  assert.equal(made.status, 201, JSON.stringify(made.body))
  const createId = made.body.id

  // Not public in any way
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  const found = await (await call(`/api/destinations?where[name][equals]=${encodeURIComponent(name)}&depth=0`)).json()
  assert.equal(found.totalDocs, 0)
  // (The route streams behind a loading shell, so its status is not a reliable signal: check the content.)
  assert.ok(!(await (await call(`/destinations/${slug}`)).text()).includes(name), "no public page exists before approval")
  const stored = await (await api(admin, "GET", `/api/submission-photos/${photo.id}?depth=0`)).json()
  assert.ok([401, 403, 404].includes((await call(`/api/submission-photos/file/${stored.filename}`)).status), "private photo is not served to the public")
  assert.equal((await call(`/manage/photo/${photo.id}`)).status, 404)
  assert.equal((await call(`/manage/photo/${photo.id}`, { headers: { Cookie: B } })).status, 404, "another administrator cannot read it")
  assert.equal((await call(`/manage/photo/${photo.id}`, { headers: { Cookie: A } })).status, 200)
  // Another administrator cannot attach someone else's upload
  const steal = await manage(B, "POST", "/manage/api/submissions", { type: "create", proposed: validBody(`S5 Steal ${run}`, { image: { upload: photo.id } }) })
  assert.equal(steal.status, 422)

  const review = await manage(admin, "POST", `/manage/api/submissions/${createId}/review`, { decision: "approve", assignToSubmitter: true })
  assert.equal(review.status, 200, JSON.stringify(review.body))
  created.destinations.push(review.body.destinationId)
  const pub = await (await call(`/api/destinations/${review.body.destinationId}?depth=1`)).json()
  assert.equal(pub.name, name)
  assert.ok(pub.image?.url, "the approved photograph is now in the public Media library")
  assert.equal(pub.image.alt, "A test photograph of the new place")
  created.media.push(pub.image.id)
  assert.equal((await call(pub.image.url)).status, 200)
  assert.equal((await call(`/destinations/${slug}`)).status, 200)
  const adminDoc = await (await api(admin, "GET", `/api/destination-admins/${ids.a}?depth=0`)).json()
  assert.ok(adminDoc.assignedDestinations.includes(review.body.destinationId), "creator assigned when the Main Administrator chose to")
  // No duplicate destination records
  const all = await (await call(`/api/destinations?where[name][equals]=${encodeURIComponent(name)}&depth=0`)).json()
  assert.equal(all.totalDocs, 1)
})

test("deleting a published destination needs the Main Administrator", async () => {
  // A has no REST delete
  assert.equal((await api(Arest, "DELETE", `/api/destinations/${ids.x}`)).status, 403)
  const request = await manage(A, "POST", "/manage/api/submissions", { type: "delete", destinationId: ids.x, deleteReason: "short" })
  assert.equal(request.status, 422, "a reason of at least 10 characters is required")
  const ok = await manage(A, "POST", "/manage/api/submissions", { type: "delete", destinationId: ids.x, deleteReason: "The site closed permanently in 2024." })
  assert.equal(ok.status, 201, JSON.stringify(ok.body))
  assert.equal((await call(`/api/destinations/${ids.x}?depth=0`)).status, 200, "still public while pending")
  assert.equal((await manage(B, "POST", "/manage/api/submissions", { type: "delete", destinationId: ids.x, deleteReason: "Not mine to delete." })).status, 422)
  const rejected = await manage(admin, "POST", `/manage/api/submissions/${ok.body.id}/review`, { decision: "reject", note: "Still open to visitors." })
  assert.equal(rejected.status, 200)
  assert.equal((await call(`/api/destinations/${ids.x}?depth=0`)).status, 200)
  // withdraw -> resubmit -> approve
  const retry = await manage(A, "PATCH", `/manage/api/submissions/${ok.body.id}`, { submit: true })
  assert.equal(retry.status, 200, JSON.stringify(retry.body))
  const approved = await manage(admin, "POST", `/manage/api/submissions/${ok.body.id}/review`, { decision: "approve" })
  assert.equal(approved.status, 200, JSON.stringify(approved.body))
  assert.equal((await call(`/api/destinations/${ids.x}?depth=0`)).status, 404)
  created.destinations = created.destinations.filter((id) => id !== ids.x)
})

test("the approval dashboard is for the Main Administrator only", async () => {
  assert.equal((await call("/manage/submissions", { headers: { Cookie: admin } })).status, 200)
  const mineOnly = await call("/manage/submissions", { headers: { Cookie: B } })
  assert.equal(mineOnly.status, 200)
  const html = await mineOnly.text()
  assert.ok(!html.includes(`S5 New Place ${run}`), "another administrator's submissions are not listed")
  assert.ok(!html.includes("Approve / reject"))
})

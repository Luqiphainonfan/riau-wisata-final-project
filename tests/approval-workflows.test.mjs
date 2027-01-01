// Sprint 5.2 Phase 5: the three approval workflows and their consistency under repeated / concurrent requests.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import { adminLogin, api, call, destLogin, j, restLogin, run, seedImage, seedImages, sleep, text } from "./_helpers.mjs"

let admin, A, Arest, region, category
const ids = { admins: [], destinations: [] }
const pw = "Tester12345!"
const count = async (name) => (await (await api(null, "GET", `/api/destinations?where[name][equals]=${encodeURIComponent(name)}&depth=0`)).json()).totalDocs
const upload = async (cookie, alt) => {
  const form = new FormData()
  form.set("file", new File([seedImage(seedImages()[0])], "wf.jpg", { type: "image/jpeg" }))
  form.set("alt", alt); form.set("credit", "Photo: test"); form.set("rights", "true")
  return (await (await call("/manage/api/photos", { method: "POST", headers: { Cookie: cookie }, body: form })).json()).id
}
const body = (name, extra = {}) => ({ name, summary: `${name} summary.`, description: `${name} description.`, region, category, address: "", latitude: null, longitude: null, hours: "", fee: "", facilities: "", contact: "", website: "", activities: [], image: null, gallery: [], ...extra })

before(async () => {
  admin = await adminLogin()
  region = (await (await api(null, "GET", "/api/regions?limit=1&depth=0")).json()).docs[0].id
  category = (await (await api(null, "GET", "/api/categories?limit=1&depth=0")).json()).docs[0].id
  for (const key of ["x", "y"]) {
    const d = await j(admin, "POST", "/api/destinations", { name: `WF ${key} ${run}`, summary: "Original summary.", description: "Original description.", region, category, hours: "Original hours" })
    ids[key] = d.body.doc.id; ids.destinations.push(d.body.doc.id)
  }
  const c = await j(admin, "POST", "/api/destination-admins", { name: "WF Manager", email: `wf-${run}@example.test`, password: pw, assignedDestinations: [ids.x, ids.y] })
  ids.admins.push(c.body.doc.id); ids.manager = c.body.doc.id
  A = (await destLogin(`wf-${run}@example.test`, pw)).cookie
  Arest = await restLogin(`wf-${run}@example.test`, pw)
})
after(async () => {
  for (const id of ids.destinations) await api(admin, "DELETE", `/api/destinations/${id}`)
  const subs = await (await api(admin, "GET", `/api/destination-submissions?where[submittedBy][equals]=${ids.manager}&limit=300&depth=0`)).json()
  for (const s of subs.docs ?? []) await api(admin, "DELETE", `/api/destination-submissions/${s.id}`)
  const photos = await (await api(admin, "GET", `/api/submission-photos?where[owner][equals]=${ids.manager}&limit=100&depth=0`)).json()
  for (const p of photos.docs ?? []) await api(admin, "DELETE", `/api/submission-photos/${p.id}`)
  for (const id of ids.admins) await api(admin, "DELETE", `/api/destination-admins/${id}`)
  const media = await (await api(admin, "GET", `/api/media?where[alt][like]=WF photo&limit=50&depth=0`)).json()
  for (const m of media.docs ?? []) await api(admin, "DELETE", `/api/media/${m.id}`)
})

test("Workflow A: new destination — draft, pending, hidden, rejected, revised, approved, never duplicated", async () => {
  const name = `WF New ${run}`
  const photo = await upload(A, `WF photo A ${run}`)
  const draft = await j(A, "POST", "/manage/api/submissions", { type: "create", proposed: body(name, { image: { upload: photo } }) })
  assert.equal(draft.status, 201)
  const doc = (await j(admin, "GET", `/api/destination-submissions/${draft.body.id}?depth=0`)).body
  assert.equal(doc.status, "draft")
  assert.equal(await count(name), 0, "draft is not public")
  assert.equal((await j(A, "PATCH", `/manage/api/submissions/${draft.body.id}`, { proposed: body(name, { image: { upload: photo } }), submit: true })).body.status, "pending")
  assert.equal(await count(name), 0, "pending is not public")
  assert.ok((await text("/manage/submissions?status=pending", admin)).includes(name), "Main Administrator sees it in the queue")
  assert.equal((await j(admin, "POST", `/manage/api/submissions/${draft.body.id}/review`, { decision: "reject", note: "Add an address please." })).status, 200)
  assert.equal(await count(name), 0, "rejected stays unpublished")
  const again = await j(A, "PATCH", `/manage/api/submissions/${draft.body.id}`, { proposed: body(name, { image: { upload: photo }, address: "Jl. Baru 1" }), submit: true })
  assert.equal(again.body.status, "pending")
  // repeated / concurrent approval: one destination, one photograph copy, one success
  const results = await Promise.all(Array.from({ length: 6 }, () => j(admin, "POST", `/manage/api/submissions/${draft.body.id}/review`, { decision: "approve" })))
  assert.equal(results.filter((r) => r.status === 200).length, 1, JSON.stringify(results.map((r) => r.status)))
  assert.equal(results.filter((r) => r.status === 422).length, 5)
  const published = await (await api(null, "GET", `/api/destinations?where[name][equals]=${encodeURIComponent(name)}&depth=1`)).json()
  assert.equal(published.totalDocs, 1, "exactly one destination")
  ids.destinations.push(published.docs[0].id)
  assert.equal(published.docs[0].address, "Jl. Baru 1")
  const copies = await (await api(admin, "GET", `/api/media?where[alt][equals]=WF photo A ${run}&depth=0`)).json()
  assert.equal(copies.totalDocs, 1, "the photograph was copied once")
  assert.equal((await j(admin, "POST", `/manage/api/submissions/${draft.body.id}/review`, { decision: "approve" })).status, 422, "a later repeat is refused too")
  assert.equal(await count(name), 1)
})

test("Workflow A: concurrent identical submissions create one submission", async () => {
  const name = `WF Dup ${run}`
  const rs = await Promise.all(Array.from({ length: 5 }, () => j(A, "POST", "/manage/api/submissions", { type: "create", proposed: body(name) })))
  assert.equal(rs.filter((r) => r.status === 201).length, 1, JSON.stringify(rs.map((r) => r.status)))
  const subs = await (await api(admin, "GET", `/api/destination-submissions?where[destinationName][equals]=${encodeURIComponent(name)}&depth=0`)).json()
  assert.equal(subs.totalDocs, 1)
})

test("Workflow B: update keeps a separate revision; compare; reject preserves; approve publishes once", async () => {
  // five simultaneous attempts to open an edit of the same destination -> one revision
  const starts = await Promise.all(Array.from({ length: 5 }, () => j(A, "POST", "/manage/api/submissions", { type: "update", destinationId: ids.x })))
  assert.equal(starts.filter((r) => r.status === 201).length, 1, JSON.stringify(starts.map((r) => r.status)))
  const id = starts.find((r) => r.status === 201).body.id
  const stored = (await j(admin, "GET", `/api/destination-submissions/${id}?depth=0`)).body
  const proposed = { ...stored.baseSnapshot, summary: "Revised summary.", hours: "New hours" }
  assert.equal((await j(A, "PATCH", `/manage/api/submissions/${id}`, { proposed, submit: true })).body.status, "pending")
  const live = (await j(null, "GET", `/api/destinations/${ids.x}?depth=0`)).body
  assert.equal(live.summary, "Original summary."); assert.equal(live.hours, "Original hours")
  const revision = (await j(admin, "GET", `/api/destination-submissions/${id}?depth=0`)).body
  assert.equal(revision.proposed.summary, "Revised summary.", "the revision is stored separately")
  const compare = await text(`/manage/submissions/${id}`, admin)
  for (const t of ["Compare changes", "Original", "New", "Published now", "Proposed"]) assert.ok(compare.includes(t), `compare shows ${t}`)
  // reject -> original preserved
  assert.equal((await j(admin, "POST", `/manage/api/submissions/${id}/review`, { decision: "reject", note: "Not verified yet." })).status, 200)
  assert.equal((await j(null, "GET", `/api/destinations/${ids.x}?depth=0`)).body.summary, "Original summary.")
  // resubmit and approve concurrently
  assert.equal((await j(A, "PATCH", `/manage/api/submissions/${id}`, { proposed, submit: true })).body.status, "pending")
  const approvals = await Promise.all(Array.from({ length: 4 }, () => j(admin, "POST", `/manage/api/submissions/${id}/review`, { decision: "approve" })))
  assert.equal(approvals.filter((r) => r.status === 200).length, 1)
  const after = (await j(null, "GET", `/api/destinations/${ids.x}?depth=0`)).body
  assert.equal(after.summary, "Revised summary."); assert.equal(after.hours, "New hours")
  const all = await (await api(admin, "GET", `/api/destination-submissions?where[destination][equals]=${ids.x}&depth=0`)).json()
  assert.equal(all.totalDocs, 1, "no duplicate revisions")
  const hist = (await j(admin, "GET", `/api/destination-submissions/${id}?depth=0`)).body.history.map((h) => h.action)
  assert.deepEqual(hist, ["created", "submitted", "rejected", "resubmitted", "approved"])
})

test("Workflow C: deletion request keeps the destination online until the Main Administrator approves, once", async () => {
  const req = await j(A, "POST", "/manage/api/submissions", { type: "delete", destinationId: ids.y, deleteReason: "Closed for good last year." })
  assert.equal(req.status, 201)
  assert.equal((await j(admin, "GET", `/api/destination-submissions/${req.body.id}?depth=0`)).body.status, "pending")
  assert.equal((await j(null, "GET", `/api/destinations/${ids.y}`)).status, 200, "still accessible")
  assert.equal((await api(Arest, "DELETE", `/api/destinations/${ids.y}`)).status, 403)
  assert.equal((await j(A, "POST", `/manage/api/submissions/${req.body.id}/review`, { decision: "approve" })).status, 403)
  assert.equal((await j(null, "GET", `/api/destinations/${ids.y}`)).status, 200)
  const dup = await j(A, "POST", "/manage/api/submissions", { type: "delete", destinationId: ids.y, deleteReason: "A second request at once." })
  assert.equal(dup.status, 422, "no second open request")
  const results = await Promise.all(Array.from({ length: 4 }, () => j(admin, "POST", `/manage/api/submissions/${req.body.id}/review`, { decision: "approve" })))
  assert.equal(results.filter((r) => r.status === 200).length, 1, JSON.stringify(results.map((r) => [r.status, r.body.error])))
  assert.equal((await j(null, "GET", `/api/destinations/${ids.y}`)).status, 404)
  ids.destinations = ids.destinations.filter((d) => d !== ids.y)
  assert.equal((await j(admin, "GET", `/api/destination-submissions/${req.body.id}?depth=0`)).body.status, "approved")
})

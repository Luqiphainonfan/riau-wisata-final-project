// Dashboard statistics must equal the database and move with real data.
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"

const base = process.env.TEST_BASE_URL
const email = process.env.TEST_ADMIN_EMAIL
const password = process.env.TEST_ADMIN_PASSWORD
if (!base || !email || !password) throw new Error("Set TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD.")
let cookie = ""
const created = []
const api = (path, init = {}) => fetch(new URL(path, base), { ...init, headers: { Cookie: cookie, ...(init.json ? { "Content-Type": "application/json" } : {}) }, body: init.json ? JSON.stringify(init.json) : undefined })
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')

async function dashboard() {
  const html = await (await api("/admin")).text()
  const summary = {}
  for (const [, label, value] of html.matchAll(/<article><small>([^<]+)<\/small><strong>(\d+)<\/strong><\/article>/g)) summary[decode(label)] = Number(value)
  const groups = {}
  for (const [, group, label, value] of html.matchAll(/<article><small>([^<]+)<\/small><h4>([^<]+)<\/h4><strong>(\d+)<\/strong><\/article>/g)) groups[`${decode(group)}|${decode(label)}`] = Number(value)
  const recent = [...html.matchAll(/<li><a href="\/admin\/collections\/destinations\/(\d+)">/g)].map((m) => Number(m[1]))
  return { summary, groups, recent, html }
}
const list = async (collection) => (await (await api(`/api/${collection}?limit=1000&depth=0`)).json())

before(async () => {
  const response = await fetch(new URL("/api/admins/login", base), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })
  assert.equal(response.status, 200)
  cookie = response.headers.getSetCookie().find((c) => c.startsWith("payload-token=")).split(";")[0]
})
after(async () => { for (const id of created) await api(`/api/destinations/${id}`, { method: "DELETE" }) })

test("dashboard totals and groups equal independent database counts", async () => {
  const [destinations, regions, categories, activities, posts] = await Promise.all(["destinations", "regions", "categories", "activities", "posts"].map(list))
  const { summary, groups } = await dashboard()
  assert.equal(summary.Destinations, destinations.totalDocs)
  assert.equal(summary["Things to Do groups"], activities.totalDocs)
  assert.equal(summary["Published news posts"] + summary["Draft news posts"], posts.totalDocs)
  for (const r of regions.docs) assert.equal(groups[`Kabupaten/kota|${r.name}`], destinations.docs.filter((d) => d.region === r.id).length, r.name)
  for (const c of categories.docs) assert.equal(groups[`Category|${c.name}`], destinations.docs.filter((d) => d.category === c.id).length, c.name)
  // Every destination is accounted for in each grouping (no silent omissions).
  const sum = (group) => Object.entries(groups).filter(([k]) => k.startsWith(group)).reduce((n, [, v]) => n + v, 0)
  const unassigned = (group) => groups[`${group}|Unassigned or unavailable`] ?? 0
  assert.equal(sum("Kabupaten/kota|"), destinations.totalDocs)
  assert.equal(sum("Category|"), destinations.totalDocs)
  assert.equal(unassigned("Kabupaten/kota"), 0)
  assert.equal(unassigned("Category"), 0)
})

test("dashboard moves by exactly one when a destination is created and deleted", async () => {
  const [regions, categories] = await Promise.all([list("regions"), list("categories")])
  const region = regions.docs.find((r) => r.name === "Rokan Hulu") ?? regions.docs[0]
  const category = categories.docs[0]
  const before = await dashboard()
  const response = await api("/api/destinations", { method: "POST", json: { name: `ZZ Dashboard ${Date.now().toString(36)}`, summary: "s", description: "d", region: region.id, category: category.id } })
  assert.equal(response.status, 201)
  const { doc } = await response.json()
  created.push(doc.id)
  const during = await dashboard()
  assert.equal(during.summary.Destinations, before.summary.Destinations + 1)
  assert.equal(during.groups[`Kabupaten/kota|${region.name}`], before.groups[`Kabupaten/kota|${region.name}`] + 1)
  assert.equal(during.groups[`Category|${category.name}`], before.groups[`Category|${category.name}`] + 1)
  assert.equal(during.recent[0], doc.id, "newest edit leads Recently updated")
  assert.equal((await api(`/api/destinations/${doc.id}`, { method: "DELETE" })).status, 200)
  created.length = 0
  const after = await dashboard()
  assert.deepEqual(after.summary, before.summary)
  assert.deepEqual(after.groups, before.groups)
})

test("the dashboard content is rendered only for administrators", async () => {
  const anonymous = await (await fetch(new URL("/admin", base))).text()
  for (const text of ["Care for the next discovery", "Destinations by region and category", "Add destination"])
    assert.ok(!anonymous.includes(text), `anonymous HTML must not contain "${text}"`)
  const html = (await dashboard()).html
  for (const text of ["Care for the next discovery", "Destinations by region and category"])
    assert.ok(html.includes(text), `admin HTML contains "${text}"`)
})

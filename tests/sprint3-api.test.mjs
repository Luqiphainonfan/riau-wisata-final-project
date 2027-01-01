import test from "node:test"
import assert from "node:assert/strict"

const base = process.env.TEST_BASE_URL
if (!base)
  throw new Error("Set TEST_BASE_URL to the running application origin.")

async function get(path) {
  const response = await fetch(new URL(path, base))
  assert.equal(response.status, 200, path)
  return response.json()
}

test("catalog filters match persisted destinations with AND semantics", async () => {
  const records = []
  let page = 1
  while (true) {
    const result = await get(`/api/destinations?limit=100&depth=0&page=${page}`)
    records.push(...result.docs)
    if (!result.hasNextPage) break
    page++
  }
  const regions = await get("/api/regions?limit=100")
  const categories = await get("/api/categories?limit=100")
  const region = regions.docs[0]?.id || ""
  const category = categories.docs[0]?.id || ""
  for (const [r, c] of [
    ["", ""],
    [region, ""],
    ["", category],
    [region, category],
  ]) {
    const params = new URLSearchParams({ limit: "100", depth: "0" })
    if (r) params.set("where[and][0][region][equals]", r)
    if (c) params.set("where[and][1][category][equals]", c)
    const result = await get(`/api/destinations?${params}`)
    const expected = records.filter(
      (d) => (!r || d.region === r) && (!c || d.category === c),
    )
    assert.equal(result.totalDocs, expected.length)
  }
})

test("anonymous visitors cannot create destinations or administrators", async () => {
  for (const [collection, data] of [
    ["destinations", { name: "Unauthorized integration probe" }],
    ["admins", { email: "unauthorized@example.invalid" }],
  ]) {
    const response = await fetch(new URL(`/api/${collection}`, base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    assert.ok(
      [401, 403].includes(response.status),
      `${collection}: ${response.status}`,
    )
  }
})

test("every region/category combination agrees with persisted records", async () => {
  const records = (await get("/api/destinations?limit=100&depth=0")).docs
  const regions = (await get("/api/regions?limit=100")).docs
  const categories = (await get("/api/categories?limit=100")).docs
  assert.ok(records.length < 100, "Expand test snapshot pagination for larger data")
  for (const region of regions) {
    for (const category of categories) {
      const query = new URLSearchParams({ limit: "100", depth: "0" })
      query.set("where[and][0][region][equals]", region.id)
      query.set("where[and][1][category][equals]", category.id)
      const result = await get(`/api/destinations?${query}`)
      const expected = records.filter(
        (record) => record.region === region.id && record.category === category.id,
      )
      assert.deepEqual(
        result.docs.map((d) => d.id).sort(),
        expected.map((d) => d.id).sort(),
        `${region.name} + ${category.name}`,
      )
    }
  }
})

test("search, empty results and pagination use the database", async () => {
  const all = await get("/api/destinations?limit=100&depth=0&sort=name")
  const paged = []
  for (let page = 1; page <= Math.max(1, all.totalDocs); page++) {
    const result = await get(`/api/destinations?limit=1&depth=0&sort=name&page=${page}`)
    paged.push(...result.docs.map((d) => d.id))
  }
  assert.deepEqual(paged, all.docs.map((d) => d.id))
  const empty = await get("/api/destinations?where[name][contains]=not-a-real-destination-38b52c")
  assert.equal(empty.totalDocs, 0)
  if (all.docs.length) {
    const name = all.docs[0].name
    const params = new URLSearchParams({ "where[name][contains]": name })
    const found = await get(`/api/destinations?${params}`)
    assert.ok(found.docs.some((d) => d.id === all.docs[0].id))
  }
})

test("anonymous and forged-session privileged operations are denied without data changes", async () => {
  const before = await get("/api/destinations?limit=100&depth=0&sort=name")
  const record = before.docs[0]
  assert.ok(record, "Requires an existing read-only fixture")
  for (const headers of [{}, { Authorization: "JWT invalid-session-token" }]) {
    for (const [path, method, data] of [
      [`/api/destinations/${record.id}`, "PATCH", { name: record.name }],
      ["/api/destinations/00000000-0000-4000-8000-000000000000", "DELETE", null],
      ["/api/regions", "POST", { name: "Unauthorized probe" }],
      ["/api/categories", "POST", { name: "Unauthorized probe" }],
      ["/api/media", "POST", { alt: "Unauthorized probe" }],
      ["/api/globals/home", "POST", {}],
    ]) {
      const response = await fetch(new URL(path, base), {
        method,
        headers: { "Content-Type": "application/json", ...headers },
        body: data === null ? undefined : JSON.stringify(data),
      })
      assert.ok([401, 403].includes(response.status), `${method} ${path}: ${response.status}`)
    }
    const form = new FormData()
    form.append("file", new Blob(["not an image"], { type: "image/jpeg" }), "spoof.jpg")
    form.append("_payload", JSON.stringify({ alt: "Unauthorized probe" }))
    const upload = await fetch(new URL("/api/media", base), {
      method: "POST", headers, body: form,
    })
    assert.ok([400, 401, 403].includes(upload.status), `upload: ${upload.status}`)
  }
  assert.deepEqual(
    (await get("/api/destinations?limit=100&depth=0&sort=name")).docs,
    before.docs,
  )
  const admins = await fetch(new URL("/api/admins", base))
  assert.ok([401, 403].includes(admins.status))
})

test("invalid password logins never issue a session and public pages remain accessible", async () => {
  for (const data of [
    {},
    { email: "malformed", password: "" },
    { email: "nonexistent@example.invalid", password: "invalid-test-password" },
  ]) {
    const response = await fetch(new URL("/api/admins/login", base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    assert.ok([400, 401, 403].includes(response.status))
    assert.equal(response.headers.get("set-cookie"), null)
  }
  for (const path of ["/", "/destinations", "/destinations/an-nur"]) {
    const response = await fetch(new URL(path, base))
    assert.equal(response.status, 200, path)
    assert.equal(new URL(response.url).pathname, path)
  }
})

test("admin pages redirect anonymous visitors to login on the server", async () => {
  for (const path of ["/admin", "/admin/collections/destinations", "/admin/collections/destinations/create"]) {
    const response = await fetch(new URL(path, base), { redirect: "manual" })
    if (response.status === 200) {
      // Next may flush the shell before a server redirect resolves.
      const html = await response.text()
      assert.ok(
        /NEXT_REDIRECT;replace;\/admin\/login(?:\?[^;]*)?;307;/.test(html),
        `${path}: expected a streamed login redirect`,
      )
      assert.ok(!html.includes('<section class="tourism-overview"'), path)
    } else {
      assert.ok([302, 303, 307, 308].includes(response.status), `${path}: ${response.status}`)
      assert.ok(response.headers.get("location")?.includes("/admin/login"), path)
    }
  }
  const missing = await fetch(new URL("/destinations/not-a-real-destination-38b52c", base))
  if (missing.status === 200) {
    const html = await missing.text()
    assert.ok(html.includes("NEXT_HTTP_ERROR_FALLBACK;404"), "Expected streamed not-found boundary")
    assert.ok(html.includes('<meta name="robots" content="noindex"'), "Missing page must not be indexed")
  } else {
    assert.equal(missing.status, 404)
  }
})

test("activities are publicly readable and ordered", async () => {
  const result = await get("/api/activities?limit=100&depth=0&sort=order")
  assert.ok(result.docs.length >= 1)
  const slugs = result.docs.map((a) => a.slug)
  assert.equal(new Set(slugs).size, slugs.length, "slugs must be unique")
  for (const a of result.docs) {
    assert.ok(a.name && a.summary, `${a.slug} needs name and summary`)
    assert.ok(Array.isArray(a.destinations?.docs), "join field must be present")
  }
})

test("activity filter returns exactly the linked destinations", async () => {
  const { docs: activities } = await get("/api/activities?limit=100&depth=0&joins[destinations][limit]=100")
  for (const activity of activities) {
    const filtered = await get(
      `/api/destinations?limit=100&depth=0&where[activities][equals]=${activity.id}`,
    )
    const joined = activity.destinations.docs.map((d) => (typeof d === "object" ? d.id : d)).sort()
    assert.deepEqual(filtered.docs.map((d) => d.id).sort(), joined, activity.slug)
    for (const d of filtered.docs)
      assert.ok(d.activities.includes(activity.id), "unrelated destination returned")
  }
  const empty = await get(`/api/destinations?depth=0&where[activities][equals]=${typeof activities[0]?.id === "number" ? 999999999 : "00000000-0000-0000-0000-000000000000"}`)
  assert.equal(empty.totalDocs, 0)
})

test("anonymous visitors cannot mutate activities, posts or destinations", async () => {
  for (const [path, body] of [
    ["/api/activities", { name: "Anon", summary: "x" }],
    ["/api/posts", { title: "Anon post" }],
    ["/api/destinations", { name: "Anon" }],
  ]) {
    const response = await fetch(new URL(path, base), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    assert.ok([401, 403].includes(response.status), `${path}: ${response.status}`)
  }
  const posts = await get("/api/posts?depth=0&limit=100")
  for (const p of posts.docs) assert.equal(p._status, "published", "drafts must be hidden from anonymous reads")
})

test("things-to-do pages render, link navigation and handle unknown slugs", async () => {
  const landing = await (await fetch(new URL("/things-to-do", base))).text()
  assert.ok(landing.includes("Things to"))
  const { docs } = await get("/api/activities?limit=1&depth=0")
  if (docs[0]) {
    const page = await fetch(new URL(`/things-to-do/${docs[0].slug}`, base))
    assert.equal(page.status, 200)
    assert.ok((await page.text()).includes(docs[0].name.replace("&", "&amp;")))
  }
  const missing = await fetch(new URL("/things-to-do/not-a-real-activity-38b52c", base))
  const html = await missing.text()
  assert.ok(missing.status === 404 || html.includes("NEXT_HTTP_ERROR_FALLBACK;404"))
})

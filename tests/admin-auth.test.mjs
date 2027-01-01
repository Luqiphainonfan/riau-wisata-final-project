// Real HTTP tests for administrator authentication and authorization.
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD (a provisioned admin),
// optional TEST_LOCKOUT_EMAIL / TEST_LOCKOUT_PASSWORD (a second, disposable admin).
import test from "node:test"
import assert from "node:assert/strict"

const base = process.env.TEST_BASE_URL
const email = process.env.TEST_ADMIN_EMAIL
const password = process.env.TEST_ADMIN_PASSWORD
if (!base || !email || !password)
  throw new Error("Set TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD.")

const json = { "Content-Type": "application/json" }
const call = (path, init = {}) => fetch(new URL(path, base), { redirect: "manual", ...init })
const login = (e, p) =>
  call("/api/admins/login", { method: "POST", headers: json, body: JSON.stringify({ email: e, password: p }) })
const cookieOf = (response) => {
  const raw = response.headers.getSetCookie().find((c) => c.startsWith("payload-token="))
  return raw ? { raw, header: raw.split(";")[0] } : null
}
async function session() {
  const response = await login(email, password)
  assert.equal(response.status, 200)
  const cookie = cookieOf(response)
  assert.ok(cookie, "login sets a session cookie")
  return cookie
}

test("invalid, unknown and malformed credentials are rejected without a session", async () => {
  const wrong = await login(email, "definitely-not-the-password")
  const unknown = await login("nobody@example.invalid", "definitely-not-the-password")
  assert.equal(wrong.status, 401)
  assert.equal(unknown.status, 401)
  assert.equal(cookieOf(wrong), null)
  assert.equal(cookieOf(unknown), null)
  // Same message for a real and an unknown account: no account enumeration.
  assert.equal((await wrong.json()).errors[0].message, (await unknown.json()).errors[0].message)
  for (const body of ['{"email":"not-an-email","password":""}', "{}", "not json", '{"email":{"$ne":null},"password":{"$ne":null}}']) {
    const response = await call("/api/admins/login", { method: "POST", headers: json, body })
    assert.ok([400, 401].includes(response.status), `${body}: ${response.status}`)
    assert.equal(cookieOf(response), null)
  }
})

test("valid login issues an HttpOnly SameSite cookie and never leaks secrets", async () => {
  const response = await login(email, password)
  assert.equal(response.status, 200)
  const cookie = cookieOf(response)
  assert.match(cookie.raw, /HttpOnly/i)
  assert.match(cookie.raw, /SameSite=Lax/i)
  const text = await response.text()
  for (const secret of ["hash", "salt", password]) assert.ok(!text.includes(secret), `login response leaks ${secret}`)
  const me = await (await call("/api/admins/me", { headers: { Cookie: cookie.header } })).text()
  assert.ok(JSON.parse(me).user.email === email)
  for (const secret of ["hash", "salt", password]) assert.ok(!me.includes(secret), `/me leaks ${secret}`)
})

test("anonymous and forged sessions have no identity", async () => {
  assert.equal((await (await call("/api/admins/me")).json()).user, null)
  const forged = "payload-token=eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MSwiY29sbGVjdGlvbiI6ImFkbWlucyJ9.AAAA"
  assert.equal((await (await call("/api/admins/me", { headers: { Cookie: forged } })).json()).user, null)
  const response = await call("/api/destinations", { method: "POST", headers: { ...json, Cookie: forged }, body: JSON.stringify({ name: "Forged probe" }) })
  assert.ok([401, 403].includes(response.status))
})

test("anonymous visitors cannot perform any privileged operation", async () => {
  const before = await (await call("/api/destinations?limit=0&depth=0")).json()
  const probes = [
    ["POST", "/api/destinations", json, '{"name":"Anon probe"}'],
    ["PATCH", "/api/destinations/1", json, '{"name":"Anon edit"}'],
    ["DELETE", "/api/destinations/1"],
    ["POST", "/api/regions", json, '{"name":"Anon region"}'],
    ["POST", "/api/categories", json, '{"name":"Anon category"}'],
    ["POST", "/api/activities", json, '{"name":"Anon activity"}'],
    ["POST", "/api/posts", json, '{"title":"Anon post"}'],
    ["POST", "/api/media", undefined, new FormData()],
    ["POST", "/api/globals/home", json, '{"highlights":[]}'],
    ["POST", "/api/admins", json, '{"email":"anon@example.invalid","password":"password123"}'],
    ["DELETE", "/api/admins/1"],
    ["POST", "/api/admins/first-register", json, '{"email":"anon@example.invalid","password":"password123"}'],
  ]
  for (const [method, path, headers, body] of probes) {
    const response = await call(path, { method, headers, body })
    // 401/403 = refused; an empty multipart upload may also be rejected as a 400 before auth finishes.
    const allowed = path === "/api/media" ? [400, 401, 403] : [401, 403]
    assert.ok(allowed.includes(response.status), `${method} ${path}: unexpected ${response.status}`)
  }
  const read = await call("/api/admins")
  assert.ok([401, 403].includes(read.status), "administrator list is private")
  const graph = await call("/api/graphql", { method: "POST", headers: json, body: JSON.stringify({ query: 'mutation { createDestination(data: {name: "gql probe"}) { id } }' }) })
  const graphBody = await graph.text()
  assert.ok(!/"createDestination":\{"id"/.test(graphBody), "GraphQL mutation must not succeed")
  const after = await (await call("/api/destinations?limit=0&depth=0")).json()
  assert.equal(after.totalDocs, before.totalDocs)
})

test("admin-only HTML routes redirect anonymous visitors and render for admins", async () => {
  for (const path of ["/admin", "/admin/collections/destinations", "/admin/collections/destinations/create", "/admin/collections/media"]) {
    const response = await call(path)
    const text = await response.text()
    assert.ok(response.status === 307 || /NEXT_REDIRECT[^"]*\/admin\/login/.test(text), `${path} must redirect to login`)
    assert.ok(!text.includes("Add destination"), `${path} must not render the dashboard`)
  }
  const cookie = await session()
  const dashboard = await call("/admin", { headers: { Cookie: cookie.header } })
  assert.equal(dashboard.status, 200)
  assert.ok((await dashboard.text()).includes("Add destination"))
})

test("public website stays reachable without login", async () => {
  for (const path of ["/", "/destinations", "/things-to-do", "/api/destinations?limit=1", "/api/regions", "/api/categories"]) {
    assert.equal((await call(path)).status, 200, path)
  }
})

test("an administrator cannot self-register more admins or delete their own account", async () => {
  const cookie = await session()
  const created = await call("/api/admins", { method: "POST", headers: { ...json, Cookie: cookie.header }, body: JSON.stringify({ email: "new-admin@example.invalid", password: "password123" }) })
  assert.ok([401, 403].includes(created.status), `create admin: ${created.status}`)
  const first = await call("/api/admins/first-register", { method: "POST", headers: json, body: JSON.stringify({ email: "x@example.invalid", password: "password123" }) })
  assert.ok([401, 403].includes(first.status), `first-register: ${first.status}`)
  const me = (await (await call("/api/admins/me", { headers: { Cookie: cookie.header } })).json()).user
  const removed = await call(`/api/admins/${me.id}`, { method: "DELETE", headers: { Cookie: cookie.header } })
  assert.ok(removed.status >= 400, `self delete: ${removed.status}`)
  assert.equal((await (await call("/api/admins/me", { headers: { Cookie: cookie.header } })).json()).user.email, email)
})

test("logout invalidates the server-side session", async () => {
  const cookie = await session()
  const token = cookie.header.split("=")[1]
  assert.equal((await (await call("/api/admins/me", { headers: { Cookie: cookie.header } })).json()).user.email, email)
  const out = await call("/api/admins/logout", { method: "POST", headers: { Cookie: cookie.header } })
  assert.equal(out.status, 200)
  // The captured cookie and bearer token are both dead after logout.
  assert.equal((await (await call("/api/admins/me", { headers: { Cookie: cookie.header } })).json()).user, null)
  assert.equal((await (await call("/api/admins/me", { headers: { Authorization: `JWT ${token}` } })).json()).user, null)
  const write = await call("/api/destinations", { method: "POST", headers: { ...json, Cookie: cookie.header }, body: JSON.stringify({ name: "After logout probe" }) })
  assert.ok([401, 403].includes(write.status))
})

test("repeated bad passwords lock the account, even for the right password", { skip: !process.env.TEST_LOCKOUT_EMAIL }, async () => {
  const e = process.env.TEST_LOCKOUT_EMAIL
  const p = process.env.TEST_LOCKOUT_PASSWORD
  for (let i = 0; i < 5; i++) assert.equal((await login(e, "wrong-password-" + i)).status, 401)
  const locked = await login(e, p)
  assert.equal(locked.status, 401)
  assert.equal(cookieOf(locked), null)
  assert.match((await locked.json()).errors[0].message, /locked|too many/i)
  // The primary admin is unaffected.
  assert.equal((await login(email, password)).status, 200)
})

test("simultaneous logins by one administrator all keep a valid session", async () => {
  const cookies = await Promise.all(Array.from({ length: 8 }, async () => (await session()).header))
  const results = await Promise.all(cookies.map(async (c) => (await (await call("/api/admins/me", { headers: { Cookie: c } })).json()).user?.email))
  assert.deepEqual(results, Array(8).fill(email))
  // A failed attempt must not leave later sign-ins waiting.
  await login(email, "wrong-password-for-timing")
  const started = Date.now()
  assert.equal((await login(email, password)).status, 200)
  assert.ok(Date.now() - started < 3000, "login after a failure is not blocked")
})

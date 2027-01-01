// Sprint 5.2 Phase 8-B: authentication for both administrator kinds.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"
import { adminEmail, adminPassword, api, call, cookieFrom, destLogin, j, restLogin, run, adminLogin, text } from "./_helpers.mjs"

let admin
const demoEmail = process.env.TEST_DEMO_EMAIL || "manager.muara@wisatariau.local"
const demoPassword = process.env.TEST_DEMO_PASSWORD || "RiauManager123!"
const ids = []
before(async () => { admin = await adminLogin() })
after(async () => { for (const id of ids) await api(admin, "DELETE", `/api/destination-admins/${id}`) })

test("Main Administrator: login, invalid password, session persistence, logout ends the session", async () => {
  const bad = await api(null, "POST", "/api/admins/login", { email: adminEmail, password: "wrong-password-xyz" })
  assert.equal(bad.status, 401)
  assert.equal(cookieFrom(bad, "payload-token"), null)
  const first = await adminLogin()
  const second = await adminLogin()
  for (let i = 0; i < 3; i++) assert.equal((await j(first, "GET", "/api/admins/me")).body.user.email, adminEmail, "session persists across requests")
  assert.equal((await j(second, "GET", "/api/admins/me")).body.user.email, adminEmail, "a second session works independently")
  assert.equal((await api(first, "POST", "/api/admins/logout")).status, 200)
  assert.equal((await j(first, "GET", "/api/admins/me")).body.user, null, "the logged-out token no longer works")
  assert.equal((await j(second, "GET", "/api/admins/me")).body.user.email, adminEmail, "other sessions are unaffected")
  assert.equal((await j(first, "GET", "/api/destination-admins")).status, 403)
})

test("Destination Administrator: login, invalid password, session persistence, logout, unauthorised access", async () => {
  assert.equal((await destLogin(demoEmail, "definitely-wrong")).status, 401)
  assert.equal((await destLogin("nobody@example.test", demoPassword)).status, 401)
  const login = await destLogin(demoEmail, demoPassword)
  assert.equal(login.status, 200)
  const cookie = login.cookie
  assert.match((await api(null, "POST", "/manage/api/login", { email: demoEmail, password: demoPassword })).headers.getSetCookie().join(";"), /HttpOnly/i, "cookie is HttpOnly")
  for (let i = 0; i < 3; i++) assert.equal((await call("/manage", { headers: { Cookie: cookie } })).status, 200, "dashboard stays reachable")
  // unauthorised: no cookie, forged cookie, wrong collection
  assert.equal((await call("/manage")).status, 307)
  assert.equal((await call("/manage", { headers: { Cookie: "dest-session=forged.token.value" } })).status, 307)
  assert.equal((await j(null, "POST", "/manage/api/submissions", { type: "create" })).status, 401)
  const cmsToken = await adminLogin()
  assert.equal((await call("/manage/api/photos", { method: "POST", headers: { Cookie: cmsToken.replace("payload-token", "dest-session") } })).status, 401, "a CMS token is not a destination session")
  // logout invalidates the session on the server, not just in the browser
  assert.equal((await api(cookie, "POST", "/manage/api/logout")).status, 200)
  assert.equal((await call("/manage", { headers: { Cookie: cookie } })).status, 307, "the old cookie no longer works")
  assert.equal((await j(cookie, "POST", "/manage/api/submissions", { type: "create" })).status, 401)
  // the REST token of a destination administrator is not a Main Administrator session
  const rest = await restLogin(demoEmail, demoPassword)
  assert.equal((await j(rest, "GET", "/api/admins/me")).body.user, null)
  assert.ok([307, 200].includes((await call("/admin/collections/regions", { headers: { Cookie: rest } })).status))
  const page = await text("/admin/collections/regions", rest)
  assert.ok(/field-email|unauthorized|not allowed|Log in|Login/i.test(page) && !page.includes("collection-list"), "the Admin panel shows a login/unauthorised screen, not the collection")
})

test("disabled accounts cannot sign in and lose existing sessions at once; reactivation restores access", async () => {
  const email = `auth-${run}@example.test`
  const c = await j(admin, "POST", "/api/destination-admins", { name: "Auth Test", email, password: "Tester12345!" })
  assert.equal(c.status, 201)
  ids.push(c.body.doc.id)
  const session = (await destLogin(email, "Tester12345!")).cookie
  assert.equal((await call("/manage", { headers: { Cookie: session } })).status, 200)
  await j(admin, "PATCH", `/api/destination-admins/${c.body.doc.id}`, { status: "suspended" })
  assert.equal((await destLogin(email, "Tester12345!")).status, 403)
  assert.equal((await call("/manage", { headers: { Cookie: session } })).status, 307)
  await j(admin, "PATCH", `/api/destination-admins/${c.body.doc.id}`, { status: "active" })
  assert.equal((await destLogin(email, "Tester12345!")).status, 200)
})

test("repeated bad passwords lock the account temporarily", async () => {
  const email = `lock-${run}@example.test`
  const c = await j(admin, "POST", "/api/destination-admins", { name: "Lock Test", email, password: "Tester12345!" })
  ids.push(c.body.doc.id)
  for (let i = 0; i < 5; i++) await destLogin(email, "wrong-wrong-wrong")
  const locked = await destLogin(email, "Tester12345!")
  assert.equal(locked.status, 429, "the correct password is refused while locked")
  assert.equal((await j(admin, "POST", `/api/destination-admins/unlock`, { email })).status < 500, true)
})

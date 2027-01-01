// Address / latitude / longitude on destinations: API rules and the real Admin create + edit forms.
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD; optional CHROMIUM_PATH, PLAYWRIGHT_MODULE.
// Creates records tagged "ZZ Location" and removes them afterwards.
import test, { after, before } from "node:test"
import assert from "node:assert/strict"

const base = process.env.TEST_BASE_URL
const email = process.env.TEST_ADMIN_EMAIL
const password = process.env.TEST_ADMIN_PASSWORD
if (!base || !email || !password) throw new Error("Set TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD.")

const tag = `ZZ Location ${Date.now().toString(36)}`
let cookie = ""
const created = []
const url = (p) => new URL(p, base)
const api = (path, init = {}) =>
  fetch(url(path), { ...init, headers: { ...(init.json ? { "Content-Type": "application/json" } : {}), Cookie: cookie, ...(init.headers || {}) }, body: init.json ? JSON.stringify(init.json) : init.body })
const count = async () => (await (await api("/api/destinations?limit=0&depth=0")).json()).totalDocs
const get = async (id) => (await api(`/api/destinations/${id}?depth=0`)).json()
const errorText = async (response) => JSON.stringify((await response.json()).errors ?? "")

let region, category, valid
before(async () => {
  const response = await fetch(url("/api/admins/login"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })
  assert.equal(response.status, 200)
  cookie = response.headers.getSetCookie().find((c) => c.startsWith("payload-token=")).split(";")[0]
  region = (await (await api("/api/regions?limit=1&sort=name")).json()).docs[0]
  category = (await (await api("/api/categories?limit=1&sort=name")).json()).docs[0]
  valid = { name: `${tag} Park`, summary: "A test summary.", description: "A longer test description.", region: region.id, category: category.id }
})
after(async () => {
  const leftovers = await (await api(`/api/destinations?limit=100&depth=0&where[name][contains]=${encodeURIComponent("ZZ Location")}`)).json()
  for (const d of leftovers.docs) await api(`/api/destinations/${d.id}`, { method: "DELETE" })
})
async function makeDestination(extra = {}) {
  const response = await api("/api/destinations", { method: "POST", json: { ...valid, name: `${tag} ${created.length}`, ...extra } })
  assert.equal(response.status, 201, await response.clone().text())
  const doc = (await response.json()).doc
  created.push(doc.id)
  return doc
}

test("decimal, negative and boundary coordinates are stored exactly", async () => {
  for (const [latitude, longitude] of [[-0.533312, 101.447812], [0.507068, -179.999999], [90, 180], [-90, -180], [0, 0], [-2.5, 100.25]]) {
    const doc = await makeDestination({ latitude, longitude, address: "Jl. Jenderal Sudirman No. 1, Pekanbaru" })
    const stored = await get(doc.id)
    assert.equal(stored.latitude, latitude)
    assert.equal(stored.longitude, longitude)
    assert.equal(stored.address, "Jl. Jenderal Sudirman No. 1, Pekanbaru")
  }
})

test("numeric strings from API clients are accepted as decimals", async () => {
  const doc = await makeDestination({ latitude: "-0.5333", longitude: " 101.4478 " })
  const stored = await get(doc.id)
  assert.deepEqual([stored.latitude, stored.longitude], [-0.5333, 101.4478])
})

test("coordinates and address are optional and can be cleared", async () => {
  const doc = await makeDestination()
  assert.equal((await get(doc.id)).latitude ?? null, null)
  assert.equal((await api(`/api/destinations/${doc.id}`, { method: "PATCH", json: { latitude: 1.5, longitude: 2.5, address: "x" } })).status, 200)
  const cleared = await api(`/api/destinations/${doc.id}`, { method: "PATCH", json: { latitude: null, longitude: null, address: "" } })
  assert.equal(cleared.status, 200, await cleared.clone().text())
  const stored = await get(doc.id)
  assert.equal(stored.latitude ?? null, null)
  assert.equal(stored.longitude ?? null, null)
})

test("out-of-range, non-numeric and one-sided coordinates are rejected with clear messages", async () => {
  const before = await count()
  for (const [label, body, expected] of [
    ["latitude 90.000001", { latitude: 90.000001, longitude: 0 }, /Latitude must be between -90 and 90/],
    ["latitude -91", { latitude: -91, longitude: 0 }, /Latitude must be between -90 and 90/],
    ["longitude 180.5", { latitude: 0, longitude: 180.5 }, /Longitude must be between -180 and 180/],
    ["longitude -181", { latitude: 0, longitude: -181 }, /Longitude must be between -180 and 180/],
    ["latitude text", { latitude: "abc", longitude: 0 }, /Latitude must be a decimal number/],
    ["longitude text", { latitude: 0, longitude: "1.2.3" }, /Longitude must be a decimal number/],
    ["longitude 12abc (must not truncate to 12)", { latitude: 0, longitude: "12abc" }, /Longitude must be a decimal number/],
    ["longitude 1e2", { latitude: 0, longitude: "1e2" }, /Longitude must be a decimal number/],
    ["latitude 0x10", { latitude: "0x10", longitude: 0 }, /Latitude must be a decimal number/],
    ["latitude only", { latitude: 1.5 }, /Enter a longitude too/],
    ["longitude only", { longitude: 101.4 }, /Enter a latitude too/],
    ["address too long", { address: "a".repeat(1001) }, /address|longer|1000/i],
  ]) {
    const response = await api("/api/destinations", { method: "POST", json: { ...valid, name: `${tag} bad`, ...body } })
    assert.equal(response.status, 400, `${label}: ${response.status}`)
    assert.match(await errorText(response), expected, label)
  }
  assert.equal(await count(), before, "nothing stored by rejected requests")
})

test("a rejected update leaves the saved location untouched", async () => {
  const doc = await makeDestination({ latitude: -0.5, longitude: 101.4, address: "Original address" })
  const response = await api(`/api/destinations/${doc.id}`, { method: "PATCH", json: { latitude: 200, address: "Changed address" } })
  assert.equal(response.status, 400)
  const stored = await get(doc.id)
  assert.deepEqual([stored.latitude, stored.longitude, stored.address], [-0.5, 101.4, "Original address"])
})

// ---- Persistence through the backend and the public detail page ----
const decode = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ")
async function publicDetail(slug) {
  const response = await fetch(url(`/destinations/${slug}`), { headers: { "Cache-Control": "no-cache" } })
  assert.equal(response.status, 200, `detail page ${slug}`)
  return decode(await response.text())
}

test("location data persists through create, fetch, public detail page, update and clear", async () => {
  const doc = await makeDestination({ latitude: -0.533312, longitude: 101.447812, address: "Jl. Sudirman No. 10, Pekanbaru" })

  // backend: by id, by slug filter and in the public list API
  const byId = await get(doc.id)
  assert.deepEqual([byId.address, byId.latitude, byId.longitude], ["Jl. Sudirman No. 10, Pekanbaru", -0.533312, 101.447812])
  assert.equal(typeof byId.latitude, "number")
  const listed = await (await fetch(url(`/api/destinations?depth=0&where[slug][equals]=${doc.slug}`))).json()
  assert.deepEqual([listed.docs[0].latitude, listed.docs[0].longitude], [-0.533312, 101.447812], "anonymous list API exposes saved coordinates")

  // public detail page uses the data-fetching + mapping layers
  let page = await publicDetail(doc.slug)
  assert.match(page, /Address Jl\. Sudirman No\. 10, Pekanbaru/)
  assert.match(page, /Coordinates -0\.533312, 101\.447812/)

  // update: backend and public page reflect the new values straight away
  const updated = await api(`/api/destinations/${doc.id}`, { method: "PATCH", json: { address: "Jl. Baru No. 2", latitude: 1.234567, longitude: -100.7654321 } })
  assert.equal(updated.status, 200, await updated.clone().text())
  assert.deepEqual(((d) => [d.address, d.latitude, d.longitude])(await get(doc.id)), ["Jl. Baru No. 2", 1.234567, -100.7654321])
  page = await publicDetail(doc.slug)
  assert.match(page, /Address Jl\. Baru No\. 2/)
  assert.match(page, /Coordinates 1\.234567, -100\.7654321/)

  // partial update does not disturb the other location fields
  assert.equal((await api(`/api/destinations/${doc.id}`, { method: "PATCH", json: { hours: "09:00 - 17:00" } })).status, 200)
  assert.deepEqual(((d) => [d.address, d.latitude, d.longitude])(await get(doc.id)), ["Jl. Baru No. 2", 1.234567, -100.7654321])

  // zero is a real coordinate, not "missing"
  assert.equal((await api(`/api/destinations/${doc.id}`, { method: "PATCH", json: { latitude: 0, longitude: 0 } })).status, 200)
  assert.deepEqual(((d) => [d.latitude, d.longitude])(await get(doc.id)), [0, 0])
  assert.match(await publicDetail(doc.slug), /Coordinates 0, 0/)

  // clearing returns to "not available"
  assert.equal((await api(`/api/destinations/${doc.id}`, { method: "PATCH", json: { latitude: null, longitude: null, address: "" } })).status, 200)
  page = await publicDetail(doc.slug)
  assert.match(page, /Address Information not available/)
  assert.match(page, /Coordinates Coordinates not available/)
})

test("public users cannot create, change or delete location data", async () => {
  const doc = await makeDestination({ latitude: -0.5, longitude: 101.4, address: "Protected address" })
  const anon = (path, method, json) => fetch(url(path), { method, headers: { "Content-Type": "application/json" }, body: json ? JSON.stringify(json) : undefined })
  for (const response of [
    await anon("/api/destinations", "POST", { ...valid, name: `${tag} anon`, latitude: 1, longitude: 1 }),
    await anon(`/api/destinations/${doc.id}`, "PATCH", { latitude: 9, longitude: 9, address: "hacked" }),
    await anon(`/api/destinations/${doc.id}`, "DELETE"),
  ]) assert.ok([401, 403].includes(response.status), `anonymous write rejected (${response.status})`)
  assert.deepEqual(((d) => [d.latitude, d.longitude, d.address])(await get(doc.id)), [-0.5, 101.4, "Protected address"])
})

// ---- Real Admin forms ----
let chromium
try {
  ;({ chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright"))
} catch {}

async function adminPage(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  const page = await context.newPage()
  await page.goto(url("/admin/login").href, { waitUntil: "networkidle" })
  await page.fill("#field-email", email)
  await page.fill("#field-password", password)
  await page.click('button[type="submit"]')
  await page.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 20000 })
  return page
}
const fieldError = async (page, name) =>
  (await page.locator(`#field-${name}`).locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," field-type ")][1]').locator(".tooltip, .field-error").allTextContents()).join(" ").trim()
// Payload validates on change (debounced) and shows the message inline; wait for it like a user would.
async function expectFieldError(page, name, pattern) {
  await page.waitForFunction(
    ({ name, source }) => {
      const field = document.querySelector(`#field-${name}`)?.closest(".field-type.error, .field-type")
      return new RegExp(source).test([...(field?.querySelectorAll(".tooltip, .field-error") ?? [])].map((e) => e.textContent).join(" "))
    },
    { name, source: pattern.source },
    { timeout: 10000 },
  )
  assert.match(await fieldError(page, name), pattern)
}
// Save once Payload's debounced form-state requests have settled (a click while one is in flight
// still rejects the record but can drop the inline highlight, which is Payload Admin behaviour).
async function save(page) {
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(1500)
  await page.click("#action-save")
}
// The destination form is grouped into tabs and only the active tab is rendered.
async function tab(page, label) {
  await page.locator(".tabs-field__tab-button", { hasText: label }).first().click()
  await page.waitForTimeout(250)
}
async function values(page) {
  await tab(page, "Basic information")
  const basic = await Promise.all(["name", "summary", "description"].map((n) => page.inputValue(`#field-${n}`)))
  await tab(page, "Location details")
  const loc = await Promise.all(["address", "latitude", "longitude"].map((n) => page.inputValue(`#field-${n}`)))
  return [...basic, ...loc]
}
async function pick(page, name) {
  await page.locator(`#field-${name}`).click()
  await page.locator(".rs__option").first().click()
}
async function layout(page) {
  await tab(page, "Location details")
  return page.evaluate(() => {
    const box = (n) => document.querySelector(`#field-${n}`).getBoundingClientRect()
    return { scroll: document.documentElement.scrollWidth - innerWidth, boxes: ["address", "latitude", "longitude"].map((n) => ({ n, l: box(n).left, r: box(n).right, h: box(n).height })), vw: innerWidth }
  })
}

for (const width of [1440, 375]) {
  test(`${width}px: Admin create and edit forms handle address, latitude and longitude`, { skip: !chromium && "playwright not available", timeout: 120000 }, async () => {
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], executablePath: process.env.CHROMIUM_PATH || undefined })
    try {
      const page = await adminPage(browser, width)
      const before = await count()

      // CREATE: fields present, labelled, with decimal-friendly inputs and guidance
      await page.goto(url("/admin/collections/destinations/create").href, { waitUntil: "networkidle" })
      await tab(page, "Location details")
      for (const [name, label] of [["address", "address"], ["latitude", "Latitude"], ["longitude", "Longitude"]]) {
        assert.equal(await page.locator(`#field-${name}`).count(), 1, `${name} input present`)
        assert.ok((await page.locator(`label[for="field-${name}"]`).textContent()).toLowerCase().includes(label.toLowerCase()))
      }
      assert.equal(await page.locator("#field-latitude").getAttribute("inputmode"), "decimal")
      assert.equal(await page.locator("#field-longitude").getAttribute("inputmode"), "decimal")
      assert.match(await page.locator("#field-latitude").locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," field-type ")][1]').textContent(), /-90 to 90/)
      const fit = await layout(page)
      assert.ok(fit.scroll <= 0, `${width}px: no horizontal scrolling (${fit.scroll})`)
      for (const b of fit.boxes) assert.ok(b.l >= 0 && b.r <= fit.vw, `${width}px: ${b.n} inside viewport`)

      // invalid latitude/longitude: clear messages, nothing lost, nothing stored
      await tab(page, "Basic information")
      await page.fill("#field-name", `${tag} UI`)
      await page.fill("#field-summary", "UI summary")
      await page.fill("#field-description", "UI description")
      await pick(page, "category")
      await tab(page, "Location details")
      await pick(page, "region")
      await page.fill("#field-address", "Jl. Merdeka No. 5, Pekanbaru")
      await page.fill("#field-latitude", "91")
      await page.fill("#field-longitude", "-181")
      await save(page)
      await tab(page, "Location details")
      await expectFieldError(page, "latitude", /Latitude must be between -90 and 90/)
      await expectFieldError(page, "longitude", /Longitude must be between -180 and 180/)
      assert.deepEqual(await values(page), [`${tag} UI`, "UI summary", "UI description", "Jl. Merdeka No. 5, Pekanbaru", "91", "-181"], "values preserved after failure")
      assert.equal(await count(), before, "no record stored")

      // one-sided pair
      await page.fill("#field-latitude", "-0.533312")
      await page.fill("#field-longitude", "")
      await save(page)
      await tab(page, "Location details")
      await expectFieldError(page, "longitude", /Enter a longitude too/)
      assert.equal(await count(), before, "one-sided coordinates are not stored")

      // valid negative + decimal values save; capture the request the form really sends
      await page.fill("#field-longitude", "101.447812")
      const sent = page.waitForRequest((r) => r.method() === "POST" && /\/api\/destinations(\?|$)/.test(r.url()))
      await save(page)
      await tab(page, "Location details")
      const payload = JSON.parse((await sent).postData().match(/name="_payload"\r?\n\r?\n(\{.*\})\r?\n--/s)[1])
      assert.equal(payload.latitude, -0.533312, "create sends numeric latitude")
      assert.equal(payload.longitude, 101.447812, "create sends numeric longitude")
      assert.equal(payload.address, "Jl. Merdeka No. 5, Pekanbaru", "create sends address")
      await page.waitForURL(/\/destinations\/\d+$/, { timeout: 20000 })
      const id = Number(page.url().match(/destinations\/(\d+)$/)[1])
      created.push(id)
      const saved = await get(id)
      assert.deepEqual([saved.latitude, saved.longitude, saved.address], [-0.533312, 101.447812, "Jl. Merdeka No. 5, Pekanbaru"])

      // EDIT: saved values pre-populate (also after a fresh load)
      await page.goto(url(`/admin/collections/destinations/${id}`).href, { waitUntil: "networkidle" })
      assert.deepEqual(await values(page), [`${tag} UI`, "UI summary", "UI description", "Jl. Merdeka No. 5, Pekanbaru", "-0.533312", "101.447812"])
      const editFit = await layout(page)
      assert.ok(editFit.scroll <= 0, `${width}px edit: no horizontal scrolling`)

      // EDIT: invalid change is rejected, form keeps the typed value, record unchanged
      await page.fill("#field-longitude", "181")
      await page.fill("#field-address", "Changed address")
      await save(page)
      await tab(page, "Location details")
      await expectFieldError(page, "longitude", /Longitude must be between -180 and 180/)
      assert.equal(await page.inputValue("#field-longitude"), "181")
      assert.equal(await page.inputValue("#field-address"), "Changed address")
      assert.deepEqual([(await get(id)).longitude, (await get(id)).address], [101.447812, "Jl. Merdeka No. 5, Pekanbaru"])

      // EDIT: valid change (southern/western, decimal) persists and reloads
      await page.fill("#field-latitude", "-2.123456")
      await page.fill("#field-longitude", "-100.654321")
      const sentEdit = page.waitForRequest((r) => ["PATCH", "POST"].includes(r.method()) && new RegExp(`/api/destinations/${id}(\\?|$)`).test(r.url()))
      await save(page)
      await tab(page, "Location details")
      const editPayload = JSON.parse((await sentEdit).postData().match(/name="_payload"\r?\n\r?\n(\{.*\})\r?\n--/s)[1])
      assert.deepEqual([editPayload.latitude, editPayload.longitude, editPayload.address], [-2.123456, -100.654321, "Changed address"], "edit sends updated numeric location fields")
      await page.waitForFunction(async () => (await (await fetch(location.pathname.replace("/admin/collections/", "/api/") + "?depth=0")).json()).longitude === -100.654321, null, { timeout: 20000 })
      await page.reload({ waitUntil: "networkidle" })
      await tab(page, "Location details")
      assert.deepEqual([await page.inputValue("#field-latitude"), await page.inputValue("#field-longitude"), await page.inputValue("#field-address")], ["-2.123456", "-100.654321", "Changed address"])
    } finally {
      await browser.close()
    }
  })
}

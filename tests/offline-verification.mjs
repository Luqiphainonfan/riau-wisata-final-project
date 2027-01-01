// Real-browser check of the offline setup. All non-localhost traffic is blocked and counted, which simulates having no internet.
// Env: BASE (default http://localhost:3000), ADMIN_EMAIL, ADMIN_PASSWORD, PLAYWRIGHT_MODULE, CHROMIUM_PATH
import assert from "node:assert/strict"
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const BASE = process.env.BASE || "http://localhost:3000"
const EMAIL = process.env.ADMIN_EMAIL, PASS = process.env.ADMIN_PASSWORD
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], executablePath: process.env.CHROMIUM_PATH || undefined })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const external = []
await ctx.route("**/*", (route) => {
  const u = new URL(route.request().url())
  if (["localhost", "127.0.0.1"].includes(u.hostname)) return route.continue()
  external.push(u.origin); return route.abort()
})
const page = await ctx.newPage()
const results = []
const check = async (name, fn) => { try { await fn(); results.push(["PASS", name]); console.log("PASS", name) } catch (e) { results.push(["FAIL", name]); console.log("FAIL", name, "-", String(e.message).split("\n")[0]) } }
const imgsOk = (p = page) => p.evaluate(() => ({ n: document.images.length, bad: [...document.images].filter((i) => !(i.complete && i.naturalWidth > 0)).length }))
const scrollAll = async () => { const h = await page.evaluate(() => document.documentElement.scrollHeight); for (let y = 0; y < h; y += 500) { await page.evaluate((v) => scrollTo(0, v), y); await page.waitForTimeout(100) } await page.waitForTimeout(500) }
const catalogReady = () => page.waitForFunction(() => !/Loading destinations/.test(document.body.innerText) && document.querySelector(".destination-grid, .empty-state"), null, { timeout: 20000 })

await check("home loads with content and every image", async () => {
  await page.goto(BASE + "/", { waitUntil: "networkidle" }); await scrollAll()
  const r = await imgsOk(); assert.ok(r.n >= 5, `only ${r.n} images`); assert.equal(r.bad, 0, `${r.bad} broken`)
  assert.ok((await page.locator("h1").first().innerText()).length > 3)
})
await check("home survives a refresh", async () => { await page.reload({ waitUntil: "networkidle" }); await scrollAll(); const r = await imgsOk(); assert.equal(r.bad, 0); assert.ok(r.n >= 5) })
await check("catalog populated, images load", async () => {
  await page.goto(BASE + "/destinations", { waitUntil: "networkidle" }); await catalogReady(); await scrollAll()
  assert.equal(await page.locator(".destination-grid > *").count(), 12); assert.equal((await imgsOk()).bad, 0)
  assert.match(await page.locator(".results-meta").first().innerText(), /41 destinations/)
})
await check("catalog search works", async () => {
  await page.fill('input[placeholder="Search by destination name"]', "Waterfall"); await page.waitForTimeout(1200); await catalogReady()
  const n = await page.locator(".destination-grid > *").count(); assert.ok(n >= 1 && n < 12, `got ${n}`)
})
await check("catalog filters work", async () => {
  await page.goto(BASE + "/destinations", { waitUntil: "networkidle" }); await catalogReady()
  await page.locator(".catalog-filters select").nth(1).selectOption({ label: "Pekanbaru" }); await page.waitForTimeout(1200); await catalogReady()
  const total = Number((await page.locator(".results-meta").first().innerText()).match(/(\d+) destinations/)[1]); assert.ok(total >= 1 && total < 41, `filtered total ${total}`)
  await page.getByRole("button", { name: "Reset filters" }).click(); await page.waitForTimeout(1200); await catalogReady()
  assert.equal(await page.locator(".destination-grid > *").count(), 12)
  assert.match(await page.locator(".results-meta").first().innerText(), /41 destinations/)
})
await check("catalog pagination works", async () => {
  await page.getByRole("button", { name: "Next" }).click(); await page.getByText("Page 2 of 4").waitFor(); await catalogReady()
  assert.ok(await page.locator(".destination-grid > *").count() > 0); await scrollAll(); assert.equal((await imgsOk()).bad, 0)
})
const slugs = (await (await fetch(BASE + "/api/destinations?limit=0&depth=0")).json()).docs.map((d) => d.slug)
for (const slug of [slugs[0], slugs[Math.floor(slugs.length / 2)], slugs.at(-1)])
  await check(`detail page /destinations/${slug}`, async () => {
    const r = await page.goto(BASE + "/destinations/" + slug, { waitUntil: "networkidle" }); assert.equal(r.status(), 200); await scrollAll()
    const i = await imgsOk(); assert.ok(i.n >= 1); assert.equal(i.bad, 0, `${i.bad} broken`)
    assert.ok(await page.locator("a[href^='/destinations/']").count() >= 1, "no related destinations")
  })
await check("every media file is served (HTTP 200, image/*)", async () => {
  const media = (await (await fetch(BASE + "/api/media?limit=0&depth=0")).json()).docs
  assert.ok(media.length >= 20)
  for (const m of media) { const r = await fetch(BASE + m.url); assert.equal(r.status, 200, m.filename); assert.match(r.headers.get("content-type") || "", /^image\//, m.filename); assert.ok((await r.arrayBuffer()).byteLength > 1000, m.filename) }
})
await check("/admin redirects to the login page when signed out", async () => {
  await page.goto(BASE + "/admin", { waitUntil: "networkidle" }); assert.match(page.url(), /\/admin\/login/)
  await page.locator("#field-email").waitFor(); assert.equal(await page.getByText(/create first user|first user/i).count(), 0)
})
await check("/admin/create-first-user redirects to login", async () => { await page.goto(BASE + "/admin/create-first-user", { waitUntil: "networkidle" }); assert.match(page.url(), /\/admin\/login/); await page.locator("#field-email").waitFor() })
await check("public first-register API is refused", async () => {
  const r = await fetch(BASE + "/api/admins/first-register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "x@example.invalid", password: "password123", "confirm-password": "password123" }) })
  assert.ok([401, 403, 404, 400].includes(r.status) && r.status !== 200, `status ${r.status}`)
  const list = await (await fetch(BASE + "/api/admins")).status; assert.ok(list === 401 || list === 403, `anonymous list status ${list}`)
})
if (EMAIL && PASS) {
  await check("wrong password is rejected", async () => { await page.goto(BASE + "/admin/login", { waitUntil: "networkidle" }); await page.fill("#field-email", EMAIL); await page.fill("#field-password", "definitely-wrong"); await page.getByRole("button", { name: /^login$/i }).click(); await page.getByText(/incorrect/i).first().waitFor({ timeout: 10000 }) })
  await check("login with the development account opens the dashboard", async () => {
    await page.goto(BASE + "/admin/login", { waitUntil: "networkidle" }); await page.fill("#field-email", EMAIL); await page.fill("#field-password", PASS)
    await page.getByRole("button", { name: /^login$/i }).click(); await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 30000 })
    await page.locator(".tourism-overview").waitFor({ timeout: 30000 }); assert.match(await page.locator(".tourism-overview").innerText(), /41/)
  })
  await check("refresh keeps the session on the dashboard", async () => { await page.reload({ waitUntil: "networkidle" }); await page.locator(".tourism-overview").waitFor({ timeout: 30000 }); assert.doesNotMatch(page.url(), /login|create-first/) })
  await check("destination list in admin shows records and thumbnails", async () => { await page.goto(BASE + "/admin/collections/destinations", { waitUntil: "networkidle" }); assert.ok(await page.locator("tbody tr").count() >= 5) })
  await check("logout returns to the login page", async () => {
    await page.goto(BASE + "/admin/logout", { waitUntil: "networkidle" }).catch(() => {})
    await page.goto(BASE + "/admin", { waitUntil: "networkidle" }); assert.match(page.url(), /\/admin\/login/)
  })
}
const failed = results.filter((r) => r[0] === "FAIL").length
console.log(`External requests blocked/attempted: ${external.length}${external.length ? " -> " + [...new Set(external)].join(", ") : ""}`)
console.log(`RESULT ${results.length - failed}/${results.length} passed`)
await browser.close()
process.exit(failed || external.length ? 1 : 0)

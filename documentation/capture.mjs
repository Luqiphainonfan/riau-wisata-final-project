// Captures documentation screenshots of the running app (read-only: nothing is saved or changed).
// Env: BASE (default http://localhost:3000), CAP_EMAIL, CAP_PASS. Output: documentation/screenshots + manifest.json
import fs from "node:fs"
const { chromium } = await import("/opt/playwright-mcp/node_modules/playwright/index.mjs")
const BASE = process.env.BASE || "http://localhost:3000"
const OUT = new URL("./screenshots/", import.meta.url).pathname
const manifest = [], failures = []
const browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" })
const page = await ctx.newPage()
const consoleErrors = []
page.on("pageerror", (e) => consoleErrors.push(String(e)))

async function settle() {
  // Hide the Next.js dev-tools badge: it is development tooling, not part of the website.
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {})
  await page.waitForLoadState("networkidle").catch(() => {})
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let y = 0; y < h; y += 500) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(120) }
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForFunction(() => [...document.images].filter((i) => !/gravatar\.com/.test(i.src)).every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(400)
  return page.evaluate(() => ({ total: document.images.length, broken: [...document.images].filter((i) => !/gravatar\.com/.test(i.src)).filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.currentSrc || i.src).slice(0, 3), height: document.documentElement.scrollHeight, loading: /Loading destinations/.test(document.body.innerText) }))
}
async function shot(id, section, title, route, note = "") {
  const info = await settle()
  await page.screenshot({ path: `${OUT}${id}.png`, fullPage: true })
  manifest.push({ id, section, title, route, note, height: info.height, images: info.total, brokenImages: info.broken.length, loadingVisible: info.loading })
  console.log("OK", id, info.height, `imgs=${info.total} broken=${info.broken.length}`)
}
async function step(id, section, title, route, fn, note) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try { await fn(); await shot(id, section, title, route, note); return } catch (e) {
      if (attempt === 2) { failures.push({ id, route, error: String(e).split("\n")[0] }); console.log("FAIL", id, String(e).split("\n")[0]) }
    }
  }
}
const go = (p) => async () => { const r = await page.goto(BASE + p, { waitUntil: "domcontentloaded" }); if (!r || r.status() >= 400) throw new Error(`HTTP ${r?.status()} for ${p}`) }
const waitCatalog = () => page.waitForFunction(() => !/Loading destinations/.test(document.body.innerText) && document.querySelector(".destination-grid, .empty-state"), null, { timeout: 15000 })

// ---- Public ----
await step("010-home", "2", "Homepage", "/", go("/"))
await step("020-catalog", "3", "Destination catalog (all destinations)", "/destinations", async () => { await go("/destinations")(); await waitCatalog() })
const search = process.env.SEARCH || "Waterfall"
await step("021-catalog-search", "3", `Catalog search: "${search}"`, "/destinations", async () => { await go("/destinations")(); await waitCatalog(); await page.fill("input[placeholder=\"Search by destination name\"]", search); await page.waitForTimeout(1200); await waitCatalog() })
await step("022-catalog-search-empty", "3", "Catalog search with no results (empty state)", "/destinations", async () => { await go("/destinations")(); await waitCatalog(); await page.fill("input[placeholder=\"Search by destination name\"]", "zzzxqw"); await page.waitForTimeout(1200); await waitCatalog() })
await step("023-catalog-category", "3", "Catalog filtered by category", "/destinations", async () => { await go("/destinations")(); await waitCatalog(); await page.locator(".catalog-filters select").nth(0).selectOption({ index: 1 }); await page.waitForTimeout(1200); await waitCatalog() }, "First category in the dropdown")
await step("024-catalog-region", "3", "Catalog filtered by region", "/destinations", async () => { await go("/destinations")(); await waitCatalog(); await page.locator(".catalog-filters select").nth(1).selectOption({ index: 1 }); await page.waitForTimeout(1200); await waitCatalog() }, "First region in the dropdown")
await step("025-catalog-combined", "3", "Catalog with category and region combined", "/destinations", async () => { await go("/destinations")(); await waitCatalog(); await page.locator(".catalog-filters select").nth(0).selectOption({ label: "Culture" }); await page.waitForTimeout(800); await page.locator(".catalog-filters select").nth(1).selectOption({ label: "Pekanbaru" }); await page.waitForTimeout(1200); await waitCatalog() })
for (const n of [2, 3, 4]) {
  await step(`03${n}-catalog-page-${n}`, "3", `Catalog page ${n}`, "/destinations", async () => {
    await go("/destinations")(); await waitCatalog()
    for (let i = 1; i < n; i++) { await page.getByRole("button", { name: "Next" }).click(); await page.waitForTimeout(1200); await waitCatalog() }
    await page.getByText(`Page ${n} of`).waitFor()
  })
}
await step("040-things-to-do", "7", "Things to Do index", "/things-to-do", go("/things-to-do"))
const acts = await (await fetch(`${BASE}/api/activities?limit=0&depth=0&sort=order`)).json()
for (const [i, a] of acts.docs.entries()) await step(`05${String(i).padStart(1, "0")}-activity-${a.slug}`, "7", `Things to Do: ${a.name}`, `/things-to-do/${a.slug}`, go(`/things-to-do/${a.slug}`))
const dests = await (await fetch(`${BASE}/api/destinations?limit=0&depth=0&sort=name`)).json()
for (const [i, d] of dests.docs.entries()) await step(`1${String(i).padStart(2, "0")}-destination-${d.slug}`, "4", `Destination: ${d.name}`, `/destinations/${d.slug}`, go(`/destinations/${d.slug}`))
await step("190-not-found", "7", "Not-found page (unknown route)", "/destinations/does-not-exist", async () => { await page.goto(BASE + "/destinations/does-not-exist", { waitUntil: "domcontentloaded" }) }, "Expected 404 state")

// ---- Admin ----
const email = process.env.CAP_EMAIL, pass = process.env.CAP_PASS
await step("200-admin-login", "5", "Admin login page", "/admin/login", go("/admin/login"))
await step("201-admin-login-error", "5", "Admin login: rejected credentials message", "/admin/login", async () => {
  await go("/admin/login")(); await page.fill("#field-email", "nobody@example.invalid"); await page.fill("#field-password", "wrong-password-demo"); await page.getByRole("button", { name: /^login$/i }).click(); await page.getByText(/incorrect|invalid/i).first().waitFor({ timeout: 10000 })
}, "Deliberately wrong demo values; no real credentials shown")
if (email && pass) {
  await page.goto(BASE + "/admin/login", { waitUntil: "networkidle" })
  await page.fill("#field-email", email); await page.fill("#field-password", pass)
  await shot("202-admin-login-filled", "5", "Admin login: form filled (password masked)", "/admin/login", "Password field is masked")
  await page.getByRole("button", { name: /^login$/i }).click()
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 30000 })
  await step("210-admin-dashboard", "5", "Admin dashboard", "/admin", async () => { await go("/admin")(); await page.locator(".tourism-overview").waitFor({ timeout: 30000 }) })
  const A = (id, sec, title, route, note) => step(id, sec, title, route, go(route), note)
  await A("300-admin-destinations-list", "6", "Destination management: list", "/admin/collections/destinations")
  await step("301-admin-destinations-create", "6", "Create destination: empty form", "/admin/collections/destinations/create", go("/admin/collections/destinations/create"))
  await step("302-admin-destinations-create-validation", "6", "Create destination: validation messages", "/admin/collections/destinations/create", async () => {
    await go("/admin/collections/destinations/create")(); await page.waitForTimeout(1500)
    await page.getByRole("button", { name: /^save$|^create$|publish/i }).first().click(); await page.locator(".field-error, .tooltip--show").first().waitFor({ timeout: 10000 })
  }, "Save clicked on an empty form; nothing is stored because validation fails")
  if (dests.docs[0]) await A("303-admin-destinations-edit", "6", `Edit destination: ${dests.docs[0].name}`, `/admin/collections/destinations/${dests.docs[0].id}`, "Opened for viewing only; nothing saved")
  await A("304-admin-media-list", "6", "Media library (uploaded images)", "/admin/collections/media")
  await A("305-admin-media-create", "6", "Image upload interface", "/admin/collections/media/create")
  await A("306-admin-regions", "7", "Regions management", "/admin/collections/regions")
  await A("307-admin-categories", "7", "Categories management", "/admin/collections/categories")
  await A("308-admin-activities", "7", "Things to Do (activities) management", "/admin/collections/activities")
  await A("309-admin-posts", "7", "News / posts management", "/admin/collections/posts")
  await A("310-admin-posts-create", "7", "News / posts: create form", "/admin/collections/posts/create")
  await A("311-admin-home-global", "7", "Homepage content (global)", "/admin/globals/home")
  await A("312-admin-admins", "7", "Administrator accounts", "/admin/collections/admins")
} else failures.push({ id: "2xx-admin-protected", route: "/admin/*", error: "No CAP_EMAIL/CAP_PASS provided" })

fs.writeFileSync(new URL("./manifest.json", import.meta.url).pathname, JSON.stringify({ capturedAt: new Date().toISOString(), base: BASE, viewport: "1440x900", manifest, failures, consoleErrors: consoleErrors.slice(0, 20) }, null, 2))
await browser.close()
console.log(`DONE shots=${manifest.length} failures=${failures.length}`)

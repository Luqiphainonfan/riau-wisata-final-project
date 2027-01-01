// Real-browser verification of the Stories page and Stories admin.
// Env: BASE, ADMIN_EMAIL, ADMIN_PASSWORD, PLAYWRIGHT_MODULE, CHROMIUM_PATH, SHOT_DIR (optional)
import assert from "node:assert/strict"
import sharp from "sharp"
import { mkdirSync } from "node:fs"
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const BASE = process.env.BASE || "http://localhost:3000"
const EMAIL = process.env.ADMIN_EMAIL, PASS = process.env.ADMIN_PASSWORD
const SHOTS = process.env.SHOT_DIR
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], executablePath: process.env.CHROMIUM_PATH || undefined })
const external = []
const results = []
const check = async (name, fn) => { try { await fn(); results.push(1); console.log("PASS", name) } catch (e) { results.push(0); console.log("FAIL", name, "-", String(e.message).split("\n")[0]) } }
async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  // Offline simulation: anything that is not localhost is blocked and counted.
  await ctx.route("**/*", (route) => { const u = new URL(route.request().url()); if (["localhost", "127.0.0.1"].includes(u.hostname)) return route.continue(); external.push(u.origin); return route.abort() })
  return { ctx, page: await ctx.newPage() }
}
const settle = async (page) => {
  await page.waitForLoadState("networkidle").catch(() => {})
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let y = 0; y < h; y += 450) { await page.evaluate((v) => scrollTo(0, v), y); await page.waitForTimeout(90) }
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300)
}
const api = (await (await fetch(`${BASE}/api/stories?limit=0&depth=1&sort=-publishedOn`)).json()).docs
const inStories = api.map((s) => s.sourceUrl)

// ---------- Public page, desktop ----------
const { page } = await newPage(1440, 900)
await check("home 'Stories' navigation opens /stories", async () => {
  await page.goto(BASE + "/", { waitUntil: "networkidle" })
  await page.locator("nav.nav .nav-links").getByRole("link", { name: "Stories" }).click()
  await page.waitForURL("**/stories"); await page.getByRole("heading", { level: 1 }).waitFor()
  assert.match(await page.locator("h1").innerText(), /Riau/)
})
await page.goto(BASE + "/stories", { waitUntil: "networkidle" }); await settle(page)
await check("featured story renders with all required parts", async () => {
  const f = page.getByTestId("featured-story"); assert.equal(await f.count(), 1)
  const feat = api.find((s) => s.featured)
  assert.equal((await f.locator("h2").innerText()).trim(), feat.title)
  assert.ok((await f.locator("time").innerText()).length > 6)
  assert.equal(await f.locator(".mag-source strong").innerText(), feat.sourceName)
  assert.equal(await f.locator("a.mag-read").getAttribute("href"), feat.sourceUrl)
})
await check("7 cards, each with image, category, title, summary, source, date, link", async () => {
  const cards = page.getByTestId("story-card"); assert.equal(await cards.count(), api.length - 1)
  for (let i = 0; i < await cards.count(); i++) {
    const c = cards.nth(i)
    for (const sel of [".eyebrow", "h3", ".mag-summary", ".mag-source strong", ".mag-source time", "a.mag-read", "img"]) assert.ok(await c.locator(sel).count(), `card ${i} missing ${sel}`)
    const words = (await c.locator(".mag-summary").innerText()).trim().split(/\s+/).length; assert.ok(words >= 30 && words <= 50, `card ${i}: ${words} words`)
  }
})
await check("links point to the stored original URLs and open safely in a new tab", async () => {
  const links = await page.locator("a.mag-read").evaluateAll((els) => els.map((a) => ({ href: a.href, target: a.target, rel: a.rel })))
  assert.equal(links.length, api.length)
  assert.deepEqual(links.map((l) => l.href).sort(), [...inStories].sort())
  for (const l of links) { assert.equal(l.target, "_blank"); assert.match(l.rel, /noopener/); assert.match(l.href, /^https:\/\//) }
})
await check("no duplicate stories: unique titles, source URLs and images", async () => {
  const titles = await page.locator("h2:has(+ .mag-summary), h3").allInnerTexts()
  assert.equal(new Set(titles).size, titles.length)
  const srcs = await page.locator(".mag-frame img").evaluateAll((els) => els.map((i) => new URL(i.currentSrc || i.src).searchParams.get("url") || i.currentSrc))
  assert.equal(new Set(srcs).size, srcs.length, "an image is repeated")
})
await check("every image loaded with a non-zero size and 3:2 frame (no broken placeholders)", async () => {
  const info = await page.locator(".mag-frame").evaluateAll((els) => els.map((f) => { const i = f.querySelector("img"); const r = f.getBoundingClientRect(); return { ok: !!i && i.complete && i.naturalWidth > 0, ratio: r.width / r.height, fallback: !!f.querySelector(".mag-fallback") } }))
  assert.equal(info.length, api.length)
  for (const x of info) { assert.ok(x.ok && !x.fallback, "broken image"); assert.ok(Math.abs(x.ratio - 1.5) < 0.02, `ratio ${x.ratio}`) }
})
await check("every image URL is served locally (HTTP 200, image/*)", async () => {
  for (const s of api) { const r = await fetch(BASE + s.image.url); assert.equal(r.status, 200, s.title); assert.match(r.headers.get("content-type"), /^image\//) }
})
await check("category filters show the right stories", async () => {
  const counts = api.reduce((a, s) => ({ ...a, [s.category]: (a[s.category] ?? 0) + 1 }), {})
  const names = { destinations: "Destinations", culture: "Culture", nature: "Nature", culinary: "Culinary", events: "Events", "travel-news": "Travel News" }
  for (const [cat, n] of Object.entries(counts)) {
    await page.getByRole("button", { name: new RegExp("^" + names[cat]) }).click()
    assert.equal(await page.getByTestId("story-card").count(), n, cat)
    assert.equal(await page.getByTestId("featured-story").count(), 0)
    for (const e of await page.locator(".mag-card .eyebrow").allInnerTexts()) assert.equal(e.toLowerCase(), names[cat].toLowerCase())
  }
  await page.getByRole("button", { name: /^All stories/ }).click()
  assert.equal(await page.getByTestId("featured-story").count(), 1); assert.equal(await page.getByTestId("story-card").count(), api.length - 1)
})
await check("page survives a refresh and the cached /stories HTML contains the stories", async () => {
  await page.reload({ waitUntil: "networkidle" }); assert.equal(await page.getByTestId("story-card").count(), api.length - 1)
  const html = await (await fetch(BASE + "/stories")).text(); assert.ok(html.includes(api[0].title.replace(/&/g, "&amp;")))
})
await check("the home page still renders its own stories section", async () => {
  await page.goto(BASE + "/", { waitUntil: "networkidle" }); assert.ok(await page.locator("section#stories").count())
})

// ---------- Responsive ----------
for (const [label, w, h, cols] of [["desktop", 1440, 900, 3], ["tablet", 768, 1024, 2], ["mobile", 375, 812, 1]]) {
  await check(`${label} ${w}px: ${cols}-column grid, no horizontal overflow, nothing clipped`, async () => {
    const { ctx, page: p } = await newPage(w, h)
    await p.goto(BASE + "/stories", { waitUntil: "networkidle" }); await settle(p)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "horizontal overflow")
    const columns = await p.evaluate(() => getComputedStyle(document.querySelector(".mag-grid")).gridTemplateColumns.split(" ").length); assert.equal(columns, cols)
    const clipped = await p.evaluate(() => [...document.querySelectorAll(".mag-card h3, .mag-card .mag-summary, .mag-feature h2")].filter((e) => e.scrollWidth > e.clientWidth + 1).length); assert.equal(clipped, 0)
    const bad = await p.evaluate(() => [...document.images].filter((i) => !(i.complete && i.naturalWidth > 0)).length); assert.equal(bad, 0)
    if (w === 375) { const chips = await p.locator(".mag-filters").evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth })); assert.ok(chips.sw >= chips.cw) }
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/stories-${label}.png`, fullPage: true })
    await ctx.close()
  })
}

// ---------- Admin ----------
if (EMAIL && PASS) {
  const { ctx, page: a } = await newPage(1440, 900)
  await a.goto(BASE + "/admin/login", { waitUntil: "networkidle" }); await a.fill("#field-email", EMAIL); await a.fill("#field-password", PASS)
  await a.getByRole("button", { name: /^login$/i }).click(); await a.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 30000 })
  const cookie = (await ctx.cookies()).filter((c) => c.name === "payload-token").map((c) => `${c.name}=${c.value}`).join("; ")
  const call = (path, init = {}) => fetch(BASE + path, { ...init, headers: { Cookie: cookie, ...(init.headers ?? {}) } })
  await check("admin lists all stories", async () => {
    await a.goto(BASE + "/admin/collections/stories", { waitUntil: "networkidle" })
    assert.equal(await a.locator("tbody tr").count(), api.length); assert.match(await a.locator("tbody").innerText(), /ANTARA|Kompas/)
  })
  await check("create form shows required-field messages when empty", async () => {
    await a.goto(BASE + "/admin/collections/stories/create", { waitUntil: "networkidle" })
    await a.getByRole("button", { name: /^save$|^create$/i }).first().click()
    await a.locator(".field-error, .tooltip--show").first().waitFor({ timeout: 10000 })
    assert.ok((await a.locator(".field-error, .tooltip--show").count()) >= 3)
  })
  const bad = async (patch, re, name) => check(`API rejects ${name}`, async () => {
    const r = await call("/api/stories", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) }); assert.equal(r.status, 400); assert.match(JSON.stringify(await r.json()), re)
  })
  const base = { title: "Judul uji validasi", summary: "x".repeat(70), category: "culture", originalTitle: "Judul asli artikel", sourceName: "Uji", publishedOn: "2026-01-01" }
  await bad({ ...base, sourceUrl: "javascript:alert(1)", image: 1 }, /http|link|image|URL/i, "a javascript: URL")
  await bad({ ...base, sourceUrl: "not a url", image: 1 }, /complete link|URL/i, "a malformed URL")
  await bad({ ...base, sourceUrl: inStories[0], image: 1 }, /unique|already|value/i, "a duplicate article URL")
  await bad({ ...base, summary: "terlalu pendek", sourceUrl: "https://example.com/a", image: 1 }, /summary|60/i, "a too-short summary")
  let mediaId, storyId
  await check("upload a local image and create a story (appears publicly)", async () => {
    const jpg = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: { r: 30, g: 120, b: 90 } } }).jpeg().toBuffer()
    const fd = new FormData(); fd.append("file", new Blob([jpg], { type: "image/jpeg" }), "stories-test-image.jpg"); fd.append("_payload", JSON.stringify({ alt: "Gambar uji cerita" }))
    const m = await call("/api/media", { method: "POST", body: fd }); assert.equal(m.status, 201, await m.clone().text()); mediaId = (await m.json()).doc.id
    const s = await call("/api/stories", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...base, title: "Cerita uji otomatis Riau", sourceUrl: "https://example.com/uji-cerita", image: mediaId, featured: true }) })
    assert.equal(s.status, 201, await s.clone().text()); storyId = (await s.json()).doc.id
    const f = await (await call(`/api/stories?limit=0&depth=0`)).json(); assert.equal(f.docs.filter((d) => d.featured).length, 1, "only one featured"); assert.equal(f.docs.find((d) => d.featured).id, storyId)
    const p = await newPage(1440, 900); await p.page.goto(BASE + "/stories", { waitUntil: "networkidle" })
    assert.equal((await p.page.getByTestId("featured-story").locator("h2").innerText()).trim(), "Cerita uji otomatis Riau"); assert.equal(await p.page.getByTestId("story-card").count(), api.length)
    await p.ctx.close()
  })
  await check("edit the story: change appears publicly", async () => {
    const r = await call(`/api/stories/${storyId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Cerita uji diperbarui", category: "nature" }) }); assert.equal(r.status, 200)
    const p = await newPage(1440, 900); await p.page.goto(BASE + "/stories", { waitUntil: "networkidle" })
    assert.match(await p.page.getByTestId("featured-story").innerText(), /Cerita uji diperbarui/); assert.match(await p.page.getByTestId("featured-story").innerText(), /Nature/i); await p.ctx.close()
  })
  await check("media in use by a story cannot be deleted", async () => { const r = await call(`/api/media/${mediaId}`, { method: "DELETE" }); assert.notEqual(r.status, 200) })
  await check("edit form opens in the admin UI", async () => { await a.goto(`${BASE}/admin/collections/stories/${storyId}`, { waitUntil: "networkidle" }); assert.equal(await a.locator("#field-title").inputValue(), "Cerita uji diperbarui") })
  await check("delete the story and its test image: both disappear", async () => {
    assert.equal((await call(`/api/stories/${storyId}`, { method: "DELETE" })).status, 200)
    assert.equal((await call(`/api/media/${mediaId}`, { method: "DELETE" })).status, 200)
    const p = await newPage(1440, 900); await p.page.goto(BASE + "/stories", { waitUntil: "networkidle" })
    assert.equal(await p.page.getByText("Cerita uji diperbarui").count(), 0); assert.equal(await p.page.getByTestId("story-card").count() + await p.page.getByTestId("featured-story").count(), api.length); await p.ctx.close()
    // restore the original featured story (the test moved the flag)
    const feat = api.find((s) => s.featured); const back = await call(`/api/stories/${feat.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ featured: true }) }); assert.equal(back.status, 200)
    const fin = await (await call(`/api/stories?limit=0&depth=0`)).json(); assert.equal(fin.totalDocs, api.length); assert.equal(fin.docs.find((d) => d.featured).id, feat.id)
  })
  await ctx.close()
}
const failed = results.filter((r) => !r).length
console.log(`External requests blocked/attempted: ${external.length}${external.length ? " -> " + [...new Set(external)].join(", ") : ""}`)
console.log(`RESULT ${results.length - failed}/${results.length} passed`)
await browser.close()
process.exit(failed || external.length ? 1 : 0)

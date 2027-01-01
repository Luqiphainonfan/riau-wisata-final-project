// End-to-end check of Plan Your Trip in a real browser, including the downloaded PDF.
// Env: BASE, PLAYWRIGHT_MODULE, CHROMIUM_PATH, OUT_DIR (default /tmp/trip-pdf)
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const BASE = process.env.BASE || "http://localhost:3000"
// Destinations without a verified photograph show a placeholder (no image in the PDF), so only photographed stops count.
const photographed = new Set((await (await fetch(BASE + "/api/destinations?limit=0&depth=0")).json()).docs.filter((d) => d.image).map((d) => d.name))
const OUT = process.env.OUT_DIR || "/tmp/trip-pdf"
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], executablePath: process.env.CHROMIUM_PATH || undefined })
const external = [], results = []
const check = async (name, fn) => { try { await fn(); results.push(1); console.log("PASS", name) } catch (e) { results.push(0); console.log("FAIL", name, "-", String(e.message).split("\n")[0]) } }
const iso = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString("en-CA") }
async function open(width = 1440, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true })
  await ctx.route("**/*", (route) => { const u = new URL(route.request().url()); if (["localhost", "127.0.0.1"].includes(u.hostname)) return route.continue(); external.push(u.origin); return route.abort() })
  const page = await ctx.newPage(); page.on("dialog", (d) => d.accept())
  return { ctx, page }
}
const dests = (await (await fetch(`${BASE}/api/destinations?limit=0&depth=1&sort=name`)).json()).docs
const names = dests.map((d) => d.name)
const next = (page) => page.getByTestId("next").click()
const waitPlanner = async (page) => { await page.goto(BASE + "/plan-your-trip", { waitUntil: "networkidle" }); await page.getByRole("heading", { name: "Trip basics" }).waitFor() }
const fillBasics = async (page, { name = "", date = iso(14), days = 3, travelers = 2 } = {}) => {
  await page.getByLabel("Trip name (optional)").fill(name); await page.getByLabel("Starting date").fill(date)
  await page.getByLabel("Trip duration (days)").fill(String(days)); await page.getByLabel("Number of travelers").fill(String(travelers))
}
const pickDestinations = async (page, list) => { for (const n of list) { await page.getByLabel("Search by name").fill(n); await page.getByRole("button", { name: new RegExp(`Add to trip.*${n.replace(/[()]/g, ".")}`) }).first().click() } await page.getByLabel("Search by name").fill("") }
const settle = async (page) => { await page.waitForLoadState("networkidle").catch(() => {}); const h = await page.evaluate(() => document.documentElement.scrollHeight); for (let y = 0; y < h; y += 500) { await page.evaluate((v) => scrollTo(0, v), y); await page.waitForTimeout(80) } await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(250) }
const imagesOk = (page) => page.evaluate(() => ({ n: document.images.length, bad: [...document.images].filter((i) => !(i.complete && i.naturalWidth > 0)).length }))

const { ctx, page } = await open()

await check("landing page: 'Plan your trip' navigation opens the hero with a Start planning call to action", async () => {
  await page.goto(BASE + "/", { waitUntil: "networkidle" })
  await page.locator("nav.nav .nav-links").getByRole("link", { name: "Plan your trip" }).click(); await page.waitForURL("**/plan-your-trip")
  assert.match(await page.locator("h1").innerText(), /itinerary/i)
  const cta = page.getByRole("link", { name: /Start planning/ }); assert.equal(await cta.getAttribute("href"), "#planner"); await cta.click()
  await page.getByRole("heading", { name: "Trip basics" }).waitFor()
})
await waitPlanner(page)
await check("step 1 validates: past date, missing date, bad duration and travelers", async () => {
  await fillBasics(page, { date: iso(-1), days: 0, travelers: 0 }); await next(page)
  const msgs = await page.locator(".field-error").allInnerTexts(); assert.ok(msgs.some((m) => /past/i.test(m)), "past"); assert.ok(msgs.some((m) => /between 1 and 14/.test(m)), "days"); assert.ok(msgs.some((m) => /travelers/.test(m)), "travelers")
  await page.getByLabel("Starting date").fill(""); await next(page); assert.ok((await page.locator(".field-error").allInnerTexts()).some((m) => /Choose your starting date/.test(m)))
  await page.getByLabel("Trip name (optional)").fill("x".repeat(80)); assert.equal((await page.getByLabel("Trip name (optional)").inputValue()).length, 80)
  assert.equal(await page.getByRole("heading", { name: "Trip basics" }).count(), 1, "must not advance")
})
const START = iso(14)
await check("valid basics advance; multiple interests can be toggled", async () => {
  await fillBasics(page, { name: "Uji perjalanan Riau", date: START, days: 3, travelers: 4 }); await page.getByLabel("Starting city or regency").selectOption("pekanbaru"); await next(page)
  await page.getByRole("heading", { name: "What do you love?" }).waitFor()
  for (const l of ["Culture & Heritage", "Historical Attractions", "Nature & Adventure"]) await page.getByRole("button", { name: l }).click()
  assert.equal(await page.locator(".trip-chip[aria-pressed=true]").count(), 3)
  await page.getByRole("button", { name: "Nature & Adventure" }).click(); assert.equal(await page.locator(".trip-chip[aria-pressed=true]").count(), 2)
  await next(page); await page.getByRole("heading", { name: "Choose your destinations" }).waitFor()
})
await check("destinations: real data shown with photos, search, category and region filters", async () => {
  assert.equal(await page.getByTestId("dest-card").count(), 12); assert.match(await page.getByTestId("selected-count").innerText(), /0 selected · 41 shown/)
  await settle(page); const i = await imagesOk(page); assert.equal(i.bad, 0)
  await page.getByLabel("Search by name").fill("waterfall"); const hits = await page.getByTestId("dest-card").count(); assert.equal(hits, names.filter((n) => /waterfall/i.test(n)).length); assert.ok(hits >= 1)
  await page.getByLabel("Search by name").fill("")
  await page.getByLabel("Regency or city").selectOption("siak"); assert.match(await page.getByTestId("selected-count").innerText(), new RegExp(`${dests.filter((d) => d.region?.slug === "siak").length} shown`))
  await page.getByLabel("Regency or city").selectOption("")
  await page.getByLabel("Category").selectOption("History"); assert.match(await page.getByTestId("selected-count").innerText(), new RegExp(`${dests.filter((d) => d.category?.name === "History").length} shown`))
  await page.getByLabel("Category").selectOption(""); await page.getByLabel("Search by name").fill("zzzzqq"); await page.getByText("No destinations match").waitFor(); await page.getByRole("button", { name: "Reset filters" }).click()
  assert.match(await page.getByTestId("selected-count").innerText(), /41 shown/)
  await page.getByRole("button", { name: "Show more destinations" }).click(); assert.equal(await page.getByTestId("dest-card").count(), 24)
})
const PICKS = ["Siak Sri Indrapura Palace (Istana Siak)", "Muara Takus Temple", "Tesso Nilo National Park"].map((n) => dests.find((d) => d.name === n || d.name.includes(n.split(" (")[0]))?.name).filter(Boolean)
await check("multiple destinations can be selected and removed", async () => {
  assert.ok(PICKS.length >= 2, `could not find picks in ${names.slice(0, 5)}`)
  await pickDestinations(page, PICKS); assert.match(await page.getByTestId("selected-count").innerText(), new RegExp(`${PICKS.length} selected`))
  await page.getByRole("button", { name: `Remove ${PICKS[0]}` }).click(); assert.match(await page.getByTestId("selected-count").innerText(), new RegExp(`${PICKS.length - 1} selected`))
  await pickDestinations(page, [PICKS[0]]); assert.equal(await page.locator(".trip-tray li").count(), PICKS.length)
})
await check("'Suggest for me' adds interest-matching places and respects capacity", async () => {
  await page.getByRole("button", { name: "Clear all" }).click(); assert.match(await page.getByTestId("selected-count").innerText(), /^0 selected/)
  await page.getByRole("button", { name: "Suggest for me" }).click(); const n = Number((await page.getByTestId("selected-count").innerText()).match(/^(\d+)/)[1]); assert.ok(n >= 3 && n <= 9, `suggested ${n}`)
  await page.getByRole("button", { name: "Clear all" }).click(); await pickDestinations(page, PICKS)
})
await check("budget: custom budget requires a number; pace selectable", async () => {
  await next(page); await page.getByRole("heading", { name: "Budget and pace" }).waitFor()
  await page.getByLabel(/Custom budget/).check(); await next(page); assert.ok(await page.locator(".field-error").first().innerText().then((t) => /budget/i.test(t)))
  await page.getByLabel(/Your budget per person/).fill("1500000"); await page.getByLabel(/^Relaxed/).check()
})
await check("itinerary is generated: all chosen places placed once, with photos, estimates and honest missing-data labels", async () => {
  await next(page); await page.getByTestId("itin-summary").waitFor()
  assert.equal(await page.getByTestId("trip-day").count(), 3)
  const placed = await page.getByTestId("trip-stop").locator("h4").allInnerTexts(); const clean = placed.map((t) => t.replace(/^\d+/, "").trim())
  assert.deepEqual([...clean].sort(), [...PICKS].sort()); assert.equal(new Set(clean).size, clean.length)
  const first = page.getByTestId("trip-stop").first(); await settle(page); assert.equal((await imagesOk(page)).bad, 0)
  const body = await first.innerText(); assert.match(body, /estimate/); assert.match(body, /Address: not available in our guide yet/)
  assert.equal(await page.locator("a[href*='google.com/maps']").count(), 0, "no maps link may be invented without location data")
  assert.match(await page.getByTestId("itin-summary").innerText(), /4 travelers/)
  const heads = await page.getByTestId("trip-day").locator("h3").allInnerTexts(); assert.equal(heads.length, 3)
  assert.match(heads[0], new RegExp(new Date(START + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" })))
})
const stopNames = async () => (await page.getByTestId("trip-day").evaluateAll((days) => days.map((d) => [...d.querySelectorAll("[data-testid=trip-stop] h4")].map((h) => h.textContent.replace(/^\d+/, "").trim()))))
await check("editing: reorder with arrows, move to another day, remove, add, notes", async () => {
  let before = await stopNames(); const flat = before.flat()
  // reorder within a day
  const di = before.findIndex((d) => d.length >= 2)
  if (di >= 0) { const [a, b] = before[di]; await page.getByRole("button", { name: `Move ${a} down` }).click(); const after = await stopNames(); assert.deepEqual(after[di].slice(0, 2), [b, a]) }
  // move to another day
  before = await stopNames(); const movable = before[0][0]; await page.getByLabel(`Move ${movable} to another day`).selectOption("2")
  let after = await stopNames(); assert.ok(after[2].includes(movable)); assert.ok(!after[0].includes(movable))
  // notes persist in state
  await page.getByLabel("Your notes").first().fill("Bawa topi dan air"); assert.equal(await page.getByLabel("Your notes").first().inputValue(), "Bawa topi dan air")
  // remove
  await page.getByRole("button", { name: `Remove ${movable}` }).click(); after = await stopNames(); assert.ok(!after.flat().includes(movable)); assert.equal(after.flat().length, flat.length - 1)
  // add (select shows only places not yet in the plan; the removed one is available again)
  await page.getByLabel("Add a place to Day 1").selectOption({ label: movable }); await page.getByRole("button", { name: "Add" }).first().click(); after = await stopNames(); assert.ok(after[0].includes(movable)); assert.equal(after.flat().length, flat.length)
  const dup = await page.getByLabel("Add a place to Day 1").locator("option", { hasText: movable }).count(); assert.equal(dup, 0, "already planned places must not be offered again")
})
await check("editing: change start date, travelers and number of days; regenerate", async () => {
  const d2 = iso(30); await page.locator(".trip-settings").getByLabel("Starting date").fill(d2)
  assert.match((await page.getByTestId("trip-day").locator("h3").first().innerText()), new RegExp(new Date(d2 + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", month: "long" })))
  await page.locator(".trip-settings").getByLabel("Travelers").fill("6"); assert.match(await page.getByTestId("itin-summary").innerText(), /6 travelers/)
  const total = (await stopNames()).flat().length
  await page.locator(".trip-settings").getByLabel("Days").fill("1"); assert.equal(await page.getByTestId("trip-day").count(), 1); assert.ok(await page.getByTestId("unscheduled-stop").count() >= 1, "removed days must not lose places")
  const un = page.getByTestId("unscheduled-stop").first(); const unName = (await un.locator("h4").innerText()).trim(); await page.getByLabel(`Schedule ${unName} on a day`).selectOption("0")
  await page.locator(".trip-settings").getByLabel("Days").fill("4"); assert.equal(await page.getByTestId("trip-day").count(), 4)
  await page.locator(".trip-settings").getByLabel("Pace").selectOption("packed"); await page.getByTestId("regenerate").click()
  const after = await stopNames(); assert.equal(after.length, 4); assert.ok(after.every((d) => d.length <= 4)); assert.ok(after.flat().length + await page.getByTestId("unscheduled-stop").count() === total)
  assert.equal((await page.getByLabel("Your notes").evaluateAll((els) => els.map((e) => e.value))).includes("Bawa topi dan air"), true, "notes survive regeneration")
})
await check("preview shows the final itinerary read-only", async () => {
  await page.getByRole("button", { name: "Preview final itinerary" }).click(); assert.equal(await page.getByLabel("Your notes").count(), 0); assert.ok(await page.getByTestId("trip-stop").count() >= 1)
  assert.match(await page.locator(".trip-notes-preview").first().innerText(), /Bawa topi/); await page.getByRole("button", { name: "Back to editing" }).click()
})
await check("the plan survives a page reload (saved on this device)", async () => {
  const before = await stopNames(); await page.reload({ waitUntil: "networkidle" }); await page.getByTestId("itin-summary").waitFor(); assert.deepEqual(await stopNames(), before)
})

// ----- PDF -----
async function downloadPdf(p, file) {
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), p.getByTestId("download-pdf").click()])
  await dl.saveAs(file); return dl.suggestedFilename()
}
const pdfCheck = (file, { stopNames: want, minPages = 4, dates = [] }) => {
  const size = statSync(file).size; assert.ok(size > 20000, `PDF too small: ${size}`); assert.equal(readFileSync(file).subarray(0, 5).toString(), "%PDF-")
  const info = execFileSync("pdfinfo", [file]).toString(); const pages = Number(info.match(/Pages:\s+(\d+)/)[1]); assert.ok(pages >= minPages, `pages ${pages}`); assert.match(info, /Page size:\s+595\.\d+ x 841\.\d+ pts \(A4\)/)
  const text = execFileSync("pdftotext", ["-layout", file, "-"]).toString()
  for (const n of want) assert.ok(text.includes(n.slice(0, 28)), `missing in PDF: ${n}`)
  for (const d of dates) assert.ok(text.includes(d), `missing date ${d}`)
  assert.match(text, new RegExp(`Page 2 of ${pages}`)); assert.match(text, new RegExp(`Page ${pages} of ${pages}`)); assert.doesNotMatch(text, /Page 1 of/)
  assert.match(text, /Disclaimer/); assert.match(text, /not included|not calculated/i)
  const imgs = execFileSync("pdfimages", ["-list", file]).toString().trim().split("\n").length - 2; assert.ok(imgs >= want.filter((n) => photographed.has(n)).length, `images ${imgs}`)
  // no blank pages, no page that is only the footer
  const per = execFileSync("sh", ["-c", `for i in $(seq 1 ${pages}); do pdftotext -f $i -l $i "${file}" - | tr -d '[:space:]' | wc -c; done`]).toString().trim().split("\n").map(Number)
  per.forEach((c, i) => assert.ok(c > 60, `page ${i + 1} is nearly empty (${c} characters)`))
  layoutCheck(file, pages)
  return { size, pages, imgs, text }
}
// Layout check from the PDF's own word boxes: no overlapping words, nothing outside the printable margins.
function layoutCheck(file, pages) {
  const html = execFileSync("pdftotext", ["-bbox", file, "-"], { maxBuffer: 64 * 1024 * 1024 }).toString()
  const pageRe = /<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g; let m, n = 0
  while ((m = pageRe.exec(html))) {
    n++; const W = +m[1], H = +m[2]; const words = [...m[3].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">/g)].map((w) => w.slice(1).map(Number))
    for (const [x0, y0, x1, y1] of words) { assert.ok(x0 >= 30 && x1 <= W - 30 && y0 >= 20 && y1 <= H - 15, `page ${n}: text outside margins (${x0.toFixed(0)},${y0.toFixed(0)})`) }
    for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
      const a = words[i], b = words[j]; const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
      if (ox > 1.5 && oy > 3) { const area = ox * oy, small = Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])); assert.ok(area / small < 0.3, `page ${n}: overlapping text at (${a[0].toFixed(0)},${a[1].toFixed(0)})`) }
    }
  }
  assert.equal(n, pages, "page count mismatch in layout check")
}
let pdfInfo
await check("PDF downloads, is a valid A4 file with all places, dates, images, page numbers", async () => {
  await page.getByRole("button", { name: /Back to editing|Preview/ }).first().isVisible().catch(() => {})
  const file = `${OUT}/itinerary-1.pdf`; const name = await downloadPdf(page, file); assert.match(name, /^Wisata-Riau-uji-perjalanan-riau-\d{4}-\d{2}-\d{2}\.pdf$/)
  const wanted = (await stopNames()).flat(); const d2 = iso(30)
  const fmt = (o) => new Date(d2 + "T00:00:00Z"); const dayStr = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(fmt())
  pdfInfo = pdfCheck(file, { stopNames: wanted, dates: [dayStr, "Uji perjalanan Riau", "Day 1", "Bawa topi dan air", "Trip overview", "Before you go"] })
  console.log(`   PDF: ${pdfInfo.pages} pages, ${(pdfInfo.size / 1024).toFixed(0)} KB, ${pdfInfo.imgs} images`)
})
await check("PDF pages render with content and nothing is clipped at the margins", async () => {
  const file = `${OUT}/itinerary-1.pdf`; execFileSync("pdftoppm", ["-r", "40", "-png", file, `${OUT}/pg1`])
  const sharp = (await import("sharp")).default
  for (const f of readdirSync(OUT).filter((x) => x.startsWith("pg1") && x.endsWith(".png"))) {
    const { data, info } = await sharp(`${OUT}/${f}`).greyscale().raw().toBuffer({ resolveWithObject: true })
    const col = (x) => { let dark = 0; for (let y = 0; y < info.height; y++) if (data[y * info.width + x] < 200) dark++; return dark }
    const isCover = f.endsWith("-01.png") || f.endsWith("-1.png")
    if (!isCover) { assert.equal(col(0) + col(1) + col(info.width - 1) + col(info.width - 2), 0, `${f}: content touches the page edge`) }
    let sum = 0; for (const v of data) sum += v; assert.ok(sum / data.length < 253, `${f} is blank`)
  }
})
await ctx.close()

// ----- Larger multi-day trip: pagination, long notes, 'unscheduled', free days -----
await check("large multi-day trip paginates without blank pages or clipped text", async () => {
  const { ctx: c2, page: p } = await open(); await waitPlanner(p)
  await fillBasics(p, { name: "Perjalanan panjang keliling Riau dengan banyak tempat menarik untuk keluarga besar", date: iso(5), days: 6, travelers: 12 }); await next(p)
  await next(p); await p.getByRole("button", { name: "Show more destinations" }).waitFor()
  await p.getByRole("button", { name: "Suggest for me" }).click()
  for (const n of [1, 2, 3]) await p.getByRole("button", { name: /Add to trip/ }).nth(n).click().catch(() => {})
  await next(p); await p.getByLabel(/^Packed/).check(); await next(p); await p.getByTestId("itin-summary").waitFor()
  const notes = p.getByLabel("Your notes"); await notes.nth(0).fill("Catatan panjang ".repeat(15)); await notes.nth(1).fill("https://example.com/" + "a".repeat(120))
  const wanted = (await p.getByTestId("trip-stop").locator("h4").allInnerTexts()).map((t) => t.replace(/^\d+/, "").trim()) 
  const file = `${OUT}/itinerary-2.pdf`; await downloadPdf(p, file)
  const r = pdfCheck(file, { stopNames: [...wanted, ...(await p.getByTestId("unscheduled-stop").locator("h4").allInnerTexts())], minPages: 6 })
  console.log(`   large PDF: ${r.pages} pages, ${(r.size / 1024).toFixed(0)} KB, ${wanted.length} stops`)
  await c2.close()
})

// ----- Responsive and offline-ish -----
for (const [label, w, h] of [["tablet", 768, 1024], ["mobile", 375, 812]]) {
  await check(`${label} ${w}px: every step fits without horizontal overflow`, async () => {
    const { ctx: c3, page: p } = await open(w, h); await waitPlanner(p)
    const noOverflow = async (s) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `overflow at ${s}`)
    await noOverflow("basics"); await fillBasics(p, { date: iso(9), days: 2, travelers: 2 }); await next(p); await noOverflow("interests"); await next(p); await noOverflow("destinations"); await settle(p)
    assert.equal((await imagesOk(p)).bad, 0); await p.getByRole("button", { name: "Suggest for me" }).click(); await next(p); await noOverflow("prefs"); await next(p); await p.getByTestId("itin-summary").waitFor(); await settle(p); await noOverflow("itinerary")
    assert.equal((await imagesOk(p)).bad, 0)
    const clipped = await p.evaluate(() => [...document.querySelectorAll(".trip-stop-copy h4, .trip-stop-copy p")].filter((e) => e.scrollWidth > e.clientWidth + 1).length); assert.equal(clipped, 0)
    await p.screenshot({ path: `${OUT}/planner-${label}.png`, fullPage: true }); await c3.close()
  })
}
const failed = results.filter((r) => !r).length
console.log(`External requests attempted: ${external.length}${external.length ? " -> " + [...new Set(external)].join(", ") : ""}`)
console.log(`RESULT ${results.length - failed}/${results.length} passed`)
await browser.close(); process.exit(failed || external.length ? 1 : 0)

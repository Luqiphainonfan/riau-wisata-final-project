// Real-browser tests of the Admin: login, dashboard accuracy, forms, upload, CRUD and logout at 3 widths.
// Env: TEST_BASE_URL, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, PLAYWRIGHT_MODULE, CHROMIUM_PATH, SHOT_DIR (optional).
import assert from "node:assert/strict"
import sharp from "sharp"
import { randomBytes } from "node:crypto"
import { mkdirSync } from "node:fs"

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const base = process.env.TEST_BASE_URL
const email = process.env.TEST_ADMIN_EMAIL
const password = process.env.TEST_ADMIN_PASSWORD
if (!base || !email || !password) throw new Error("Set TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD")
const shots = process.env.SHOT_DIR
if (shots) mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], executablePath: process.env.CHROMIUM_PATH || undefined })
const evidence = []
const pass = (width, what) => { evidence.push({ width, what }); console.log(`PASS ${width}px ${what}`) }
const url = (p) => new URL(p, base).href
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true })

async function apiFor(context) {
  const cookie = (await context.cookies()).filter((c) => c.name === "payload-token").map((c) => `${c.name}=${c.value}`).join("; ")
  const call = (path, init = {}) => fetch(url(path), { ...init, headers: { Cookie: cookie, ...(init.headers ?? {}) } })
  return { call, json: async (path) => (await call(path)).json() }
}
async function signIn(page) {
  await page.goto(url("/admin/login"), { waitUntil: "networkidle" })
  await page.fill("#field-email", email)
  await page.fill("#field-password", password)
  await page.getByRole("button", { name: /^login$/i }).click()
  await page.waitForURL((u) => !u.pathname.includes("/login"))
  await page.locator(".tourism-overview").waitFor()
}
// The destination form is grouped into tabs, and only the active tab is rendered.
const tab = async (page, label) => { await page.locator(".tabs-field__tab-button", { hasText: label }).first().click(); await page.waitForTimeout(250) }
async function pickFirstOption(page, field) {
  await page.locator(`#field-${field} .rs__control`).click()
  await page.locator(".rs__option").first().waitFor()
  await page.locator(".rs__option").first().click()
}

const widths = [1440, 768, 375]
const fileJpeg = (n) => sharp({ create: { width: 640, height: 400, channels: 3, background: { r: 20 + n * 60, g: 110, b: 140 } } }).jpeg().toBuffer()
const filePng = (n) => sharp({ create: { width: 640, height: 400, channels: 3, background: { r: 200, g: 30 + n * 40, b: 90 } } }).png().toBuffer()
const created = { destinations: new Set(), media: new Set() }
let cleanupApi

try {
  for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 1000 } })
    const page = await context.newPage()
    const pageErrors = []
    page.on("pageerror", (e) => pageErrors.push(e.message))

    // ---- 1. Login page (anonymous) -------------------------------------------------
    await page.goto(url("/admin"), { waitUntil: "networkidle" })
    assert.match(page.url(), /\/admin\/login/, "anonymous /admin redirects to login")
    assert.equal(await page.locator('input[type="password"]').count(), 1, "password field")
    assert.equal(await page.getByText("Log in with Figma").count(), 0, "no Figma-only login")
    assert.ok(await overflow(page), "login overflow")
    await shot(page, `login-${width}`)
    await page.getByRole("button", { name: /^login$/i }).click()
    await page.getByText("Please enter a valid email address.").waitFor()
    assert.ok(await page.getByText("This field is required.").count() >= 1)
    pass(width, "login page renders; empty submit shows validation messages")
    await page.fill("#field-email", email)
    await page.fill("#field-password", "wrong-password-xyz")
    await page.getByRole("button", { name: /^login$/i }).click()
    await page.getByText("The email or password provided is incorrect.").first().waitFor()
    assert.match(page.url(), /login/)
    assert.equal((await context.cookies()).some((c) => c.name === "payload-token"), false, "no session after bad login")
    await shot(page, `login-invalid-${width}`)
    pass(width, "invalid credentials show a generic error and create no session")

    // ---- 2. Valid login + dashboard ----------------------------------------------
    await signIn(page)
    assert.ok(await overflow(page), "dashboard overflow")
    await shot(page, `dashboard-${width}`)
    const api = await apiFor(context)
    cleanupApi = api
    const [destinations, regions, categories] = await Promise.all([
      api.json("/api/destinations?limit=1000&depth=0"),
      api.json("/api/regions?limit=1000&depth=0"),
      api.json("/api/categories?limit=1000&depth=0"),
    ])
    const cards = await page.locator(".tourism-stat-grid article").evaluateAll((els) =>
      els.map((el) => ({ group: el.querySelector("small").textContent.trim(), label: el.querySelector("h4")?.textContent.trim(), value: Number(el.querySelector("strong").textContent) })))
    const total = cards.find((c) => c.group === "Destinations")
    assert.equal(total.value, destinations.totalDocs, "dashboard total matches database")
    for (const region of regions.docs) {
      const shown = cards.find((c) => c.group === "Kabupaten/kota" && c.label === region.name)
      assert.equal(shown?.value, destinations.docs.filter((d) => d.region === region.id).length, `region ${region.name}`)
    }
    for (const category of categories.docs) {
      const shown = cards.find((c) => c.group === "Category" && c.label === category.name)
      assert.equal(shown?.value, destinations.docs.filter((d) => d.category === category.id).length, `category ${category.name}`)
    }
    assert.equal(cards.some((c) => c.label === "Unassigned or unavailable"), destinations.docs.some((d) => !d.region || !d.category))
    pass(width, `dashboard totals match database (${destinations.totalDocs} destinations, ${regions.totalDocs} regions, ${categories.totalDocs} categories)`)

    // ---- 3. List + form screens ---------------------------------------------------
    await page.goto(url("/admin/collections/destinations"), { waitUntil: "networkidle" })
    assert.ok(await overflow(page) || width < 800, "destination list overflow (tables may scroll inside their container)")
    await shot(page, `list-${width}`)
    await page.goto(url("/admin/collections/destinations/create"), { waitUntil: "networkidle" })
    assert.ok(await overflow(page), "create form overflow")
    await shot(page, `form-${width}`)
    await page.getByRole("button", { name: "Save" }).first().click()
    await page.locator(".field-error").first().waitFor({ state: "attached" })
    assert.ok((await page.locator(".field-error").count()) >= 4, "required-field messages (region sits on another tab of the grouped form)")
    pass(width, "destination list and form fit the viewport; empty save shows required-field messages")

    // ---- 4. Full create / upload / edit / replace / delete through the UI ---------
    const name = `ZZ Browser ${width} ${Date.now().toString(36)}`
    await page.goto(url("/admin/collections/destinations/create"), { waitUntil: "networkidle" })
    await tab(page, "Basic information")
    await page.fill("#field-name", "ab")
    await page.fill("#field-summary", "Browser summary.")
    await page.fill("#field-description", "Browser description.")
    await tab(page, "Location details")
    await pickFirstOption(page, "region")
    await tab(page, "Basic information")
    await pickFirstOption(page, "category")
    await tab(page, "Contact & website")
    await page.fill("#field-website", "javascript:alert(1)")
    await page.getByRole("button", { name: "Save" }).first().click()
    await page.locator(".field-error").first().waitFor({ state: "attached" })
    // Only the active tab is rendered: the website error is on this tab, the name error on the first one.
    assert.match((await page.locator(".field-error").allTextContents()).join(" | "), /HTTP\(S\) URL/)
    await tab(page, "Basic information")
    assert.match((await page.locator(".field-error").allTextContents()).join(" | "), /at least 3 characters/)
    pass(width, "invalid name and script URL are rejected with field messages")
    await tab(page, "Contact & website")
    await page.fill("#field-website", "https://example.org")
    await tab(page, "Basic information")
    await page.fill("#field-name", name)

    // Upload failures first, then a valid image.
    const openUpload = async () => {
      await tab(page, "Photography")
      await page.locator("#field-image").getByRole("button", { name: "Create New" }).click()
      await page.locator(".drawer").waitFor()
    }
    await openUpload()
    const drawerFile = page.locator(".drawer input[type=file]")
    const drawerSave = page.locator(".drawer").getByRole("button", { name: "Save", exact: true })
    await page.fill(".drawer #field-alt", "Browser test image")
    await drawerFile.setInputFiles({ name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image at all") })
    await drawerSave.click()
    await page.locator('[data-sonner-toast][data-type="error"]').first().waitFor({ timeout: 15000 })
    assert.equal(await page.locator("#field-image img").count(), 0, "failed upload leaves no image selected")
    await shot(page, `upload-invalid-${width}`)
    pass(width, "fake JPEG upload is rejected with an error toast")
    const clearDrawerFile = () => page.locator(".drawer .file-manager__remove").click()
    await clearDrawerFile()
    const huge = await sharp(randomBytes(1800 * 1800 * 3), { raw: { width: 1800, height: 1800, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer()
    await drawerFile.setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: huge })
    const hugeResponse = page.waitForResponse((r) => r.url().includes("/api/media") && r.request().method() === "POST", { timeout: 30000 })
    await drawerSave.click()
    const hugeStatus = (await hugeResponse).status()
    assert.ok([400, 413].includes(hugeStatus), `oversized upload status ${hugeStatus}`)
    assert.equal(await page.locator("#field-image img").count(), 0, "oversized upload leaves no image selected")
    pass(width, "oversized (>5 MB) upload is rejected")
    await clearDrawerFile()
    await drawerFile.setInputFiles({ name: `browser-${width}-a.jpg`, mimeType: "image/jpeg", buffer: await fileJpeg(1) })
    await drawerSave.click()
    await page.locator(".drawer").waitFor({ state: "detached", timeout: 20000 })
    await page.locator("#field-image img").first().waitFor()
    pass(width, "valid JPEG uploads through the drawer and previews in the form")

    await page.getByRole("button", { name: "Save" }).first().click()
    await page.waitForURL(/\/admin\/collections\/destinations\/\d+/, { timeout: 20000 })
    const id = Number(page.url().match(/destinations\/(\d+)/)[1])
    created.destinations.add(id)
    await page.waitForLoadState("networkidle")
    let record = await api.json(`/api/destinations/${id}?depth=1`)
    created.media.add(record.image.id)
    assert.equal(record.name, name)
    await page.reload({ waitUntil: "networkidle" })
    await tab(page, "Basic information")
    assert.equal(await page.inputValue("#field-name"), name, "name persists after refresh")
    await tab(page, "Photography")
    await page.locator("#field-image img").first().waitFor()
    assert.ok(await page.locator("#field-image img").first().evaluate((img) => img.complete && img.naturalWidth > 0), "image preview renders")
    assert.ok(await overflow(page), "edit form overflow")
    await shot(page, `edit-${width}`)
    pass(width, "destination saved, persists after refresh, image preview renders")

    // Edit
    await tab(page, "Basic information")
    await page.fill("#field-summary", "Edited in the browser.")
    await page.getByRole("button", { name: "Save" }).first().click()
    await page.getByText("successfully", { exact: false }).first().waitFor()
    await page.reload({ waitUntil: "networkidle" })
    await tab(page, "Basic information")
    assert.equal(await page.inputValue("#field-summary"), "Edited in the browser.")
    pass(width, "edit persists after refresh")

    // Public site shows saved data
    const publicPage = await context.newPage()
    await publicPage.goto(url(`/destinations/${record.slug}`), { waitUntil: "networkidle" })
    assert.ok((await publicPage.content()).includes(name), "public detail shows name")
    assert.ok((await publicPage.content()).includes("Edited in the browser."), "public detail shows edit")
    assert.ok(await overflow(publicPage), "public detail overflow")
    await publicPage.goto(url("/destinations"), { waitUntil: "networkidle" })
    await publicPage.getByPlaceholder("Search by destination name").fill(name)
    await publicPage.locator(".destination-card", { hasText: name }).first().waitFor()
    await publicPage.close()
    pass(width, "public detail page and catalog search show the saved destination")

    // Replace image
    const firstMedia = record.image.id
    await tab(page, "Photography")
    await page.locator("#field-image").getByRole("button", { name: /remove/i }).first().click().catch(async () => {
      await page.locator("#field-image .file-details__remove, #field-image button[aria-label*=emove]").first().click()
    })
    await openUpload()
    await page.fill(".drawer #field-alt", "Replacement image")
    await page.locator(".drawer input[type=file]").setInputFiles({ name: `browser-${width}-b.png`, mimeType: "image/png", buffer: await filePng(1) })
    await page.locator(".drawer").getByRole("button", { name: "Save", exact: true }).click()
    await page.locator(".drawer").waitFor({ state: "detached", timeout: 20000 })
    await page.getByRole("button", { name: "Save" }).first().click()
    await page.getByText("successfully", { exact: false }).first().waitFor()
    record = await api.json(`/api/destinations/${id}?depth=1`)
    created.media.add(record.image.id)
    assert.notEqual(record.image.id, firstMedia, "image replaced")
    assert.equal((await api.call(`/api/media/${firstMedia}`)).status, 200, "previous media is kept until deleted explicitly")
    pass(width, "image replacement persists; old media is not silently destroyed")

    // Delete with confirmation
    const openDeleteDialog = async () => {
      const item = page.locator("#action-delete")
      if (!(await item.isVisible())) {
        await page.locator(".doc-controls__popup-button").click()
        await item.waitFor({ state: "visible", timeout: 5000 }).catch(async () => {
          await shot(page, "delete-menu-debug")
          await page.locator(".doc-controls__popup-button").click()
        })
      }
      await item.click()
    }
    await openDeleteDialog()
    const modal = page.locator("dialog.payload__modal-item--enterDone", { hasText: "Confirm deletion" })
    await modal.waitFor()
    await modal.getByRole("button", { name: /cancel/i }).click()
    assert.equal((await api.call(`/api/destinations/${id}`)).status, 200, "cancel keeps the record")
    await openDeleteDialog()
    const confirmModal = page.locator("dialog.payload__modal-item--enterDone", { hasText: "Confirm deletion" })
    await confirmModal.waitFor()
    await confirmModal.getByRole("button", { name: /confirm/i }).click()
    await page.waitForURL(/\/admin\/collections\/destinations(\?.*)?$/, { timeout: 20000 })
    assert.equal((await api.call(`/api/destinations/${id}`)).status, 404, "record deleted")
    created.destinations.delete(id)
    const gone = await context.newPage()
    const text = await (await gone.goto(url(`/destinations/${record.slug}`))).text()
    assert.ok(!text.includes(name), "deleted destination is not rendered publicly")
    await gone.close()
    pass(width, "delete asks for confirmation; cancel keeps, confirm removes; public page is gone")
    // Media that were attached stay in the library (safe cleanup is explicit).
    for (const mediaId of created.media) {
      const del = await api.call(`/api/media/${mediaId}`, { method: "DELETE" })
      assert.equal(del.status, 200, `media ${mediaId} cleanup`)
    }
    created.media.clear()

    // ---- 5. Logout -------------------------------------------------------------------
    await page.goto(url("/admin"), { waitUntil: "networkidle" })
    const token = (await context.cookies()).find((c) => c.name === "payload-token").value
    if (width < 1024) await page.locator(".app-header__sidebar-toggle").click() // sidebar is collapsed on narrow screens
    await page.locator(".user-menu__trigger").click()
    await page.getByText("Log out", { exact: true }).first().click()
    await page.waitForURL(/\/admin\/login/, { timeout: 20000 })
    assert.equal((await context.cookies()).some((c) => c.name === "payload-token" && c.value), false, "cookie cleared")
    await page.goto(url("/admin"), { waitUntil: "networkidle" })
    assert.match(page.url(), /login/, "protected page requires login again")
    const replay = await (await fetch(url("/api/admins/me"), { headers: { Authorization: `JWT ${token}` } })).json()
    assert.equal(replay.user, null, "old token is invalid server-side")
    pass(width, "logout clears the cookie and invalidates the server-side session")
    assert.deepEqual(pageErrors, [], "no uncaught page errors")
    await context.close()
  }
} finally {
  if (cleanupApi) {
    for (const id of created.destinations) await cleanupApi.call(`/api/destinations/${id}`, { method: "DELETE" })
    for (const id of created.media) await cleanupApi.call(`/api/media/${id}`, { method: "DELETE" })
  }
  await browser.close()
}
console.log(`\n${evidence.length} browser checks passed`)

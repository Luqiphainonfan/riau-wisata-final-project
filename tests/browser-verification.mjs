import assert from "node:assert/strict"

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const base = process.env.TEST_BASE_URL
if (!base) throw new Error("Set TEST_BASE_URL to the running application origin")
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], executablePath: process.env.CHROMIUM_PATH || undefined })
const evidence = []
try {
  const records = await (await fetch(new URL("/api/destinations?limit=100&depth=0", base))).json()
  for (const width of [1440, 768, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } })
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    for (const path of ["/", "/destinations", ...records.docs.map((d) => `/destinations/${d.slug}`), "/admin/login"]) {
      const response = await page.goto(new URL(path, base).href, { waitUntil: "networkidle" })
      assert.equal(response.status(), 200, path)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path}: overflow at ${width}`)
      if (!path.startsWith("/admin")) {
        const images = page.locator("img")
        for (let index = 0; index < await images.count(); index++) {
          const image = images.nth(index)
          await image.scrollIntoViewIfNeeded()
          await image.evaluate((img) => img.complete || new Promise((resolve) => {
            img.addEventListener("load", resolve, { once: true })
            img.addEventListener("error", resolve, { once: true })
          }))
          assert.ok(await image.evaluate((img) => img.naturalWidth > 0), `${path}: failed image`)
        }
      } else {
        assert.ok((await page.getByText("Log in with Figma", { exact: false }).count()) + (await page.locator("input[type=password]").count()), "admin login form")
        if (process.env.TEST_LOCAL_MODE !== "1") assert.equal(await page.locator('input[type="password"]').count(), 0)
      }
      evidence.push({ width, path, status: "PASS" })
    }
    await page.goto(new URL("/destinations", base).href, { waitUntil: "networkidle" })
    const search = page.getByPlaceholder("Search by destination name")
    await search.fill("not-a-real-destination-38b52c")
    await page.getByRole("heading", { name: "No destinations found" }).waitFor()
    await page.getByRole("button", { name: "Show all destinations" }).click()
    await page.locator(".destination-card").first().waitFor()
    const selects = page.locator(".catalog-filters select")
    const categories = await (await fetch(new URL("/api/categories?limit=100", base))).json()
    const regions = await (await fetch(new URL("/api/regions?limit=100", base))).json()
    const region = regions.docs.find((r) => r.name === "Pekanbaru")
    const category = categories.docs.find((c) => c.name === "Culture")
    await selects.nth(0).selectOption(String(category.id))
    await selects.nth(1).selectOption(String(region.id))
    await page.waitForFunction(() => location.search.includes("category=") && location.search.includes("region="))
    const expected = Math.min(12, records.docs.filter((d) => d.region === region.id && d.category === category.id).length)
    assert.equal(await page.locator(".destination-card").count(), expected)
    await page.reload({ waitUntil: "networkidle" })
    await page.waitForFunction((count) => document.querySelectorAll(".destination-card").length === count, expected)
    assert.equal(await selects.nth(0).inputValue(), String(category.id))
    assert.equal(await selects.nth(1).inputValue(), String(region.id))
    await page.getByRole("button", { name: "Reset filters" }).click()
    await page.waitForFunction(() => location.search === "")
    assert.equal(await page.locator(".destination-card").count(), Math.min(12, records.totalDocs))
    if (records.totalDocs > 12) {
      await page.getByRole("button", { name: "Next" }).click()
      await page.waitForFunction(() => location.search.includes("page=2"))
      await page.locator(".destination-card").first().waitFor()
      assert.equal(await page.locator(".destination-card").count(), Math.min(12, records.totalDocs - 12))
      await page.getByRole("button", { name: "Reset filters" }).click().catch(() => {})
      await page.goto(new URL("/destinations", base).href, { waitUntil: "networkidle" })
    }
    let releaseResponse
    const delayedResponse = new Promise((resolve) => { releaseResponse = resolve })
    await page.route("**/api/destinations?**", async (route) => {
      await delayedResponse
      await route.fulfill({
        status: 503, contentType: "application/json", body: '{"errors":[{"message":"Test outage"}]}',
      })
    })
    await search.fill("Kampar")
    await page.getByText("Loading destinations…", { exact: true }).waitFor()
    releaseResponse()
    await page.locator(".notice.error").waitFor()
    await page.getByRole("button", { name: "Try again" }).waitFor({ state: "visible" })
    await page.unroute("**/api/destinations?**")
    await page.getByRole("button", { name: "Try again" }).click()
    await page.locator(".destination-card").first().waitFor()
    assert.deepEqual(errors, [], `browser errors at ${width}`)
    evidence.push({ width, interactions: "filters/reset/search/empty/reload/loading/error/retry", status: "PASS" })
    for (const path of ["/admin", "/admin/collections/destinations", "/admin/collections/destinations/create"]) {
      await page.goto(new URL(path, base).href, { waitUntil: "networkidle" })
      await page.waitForURL("**/admin/login**")
      assert.equal(await page.locator(".tourism-overview").count(), 0)
    }
    evidence.push({ width, anonymousAdminGuards: "dashboard/list/create redirect to login", status: "PASS" })
    await page.close()
  }
  for (const width of [1440, 768, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await page.goto(new URL("/things-to-do", base).href, { waitUntil: "networkidle" })
    assert.ok(await page.locator(".activity-card").count(), `activity cards at ${width}`)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    assert.equal(overflow, false, `no horizontal overflow at ${width}`)
    await page.locator(".activity-card h2 a").first().click()
    await page.waitForURL("**/things-to-do/*")
    assert.ok(await page.locator("h1").count())
    evidence.push({ width, thingsToDo: "landing + activity page", status: "PASS" })
    await page.close()
  }
  const studio = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  await studio.goto(new URL("/", base).href, { waitUntil: "networkidle" })
  await studio.getByRole("button", { name: "forest color theme" }).click()
  assert.ok(await studio.locator(".app.accent-forest").count())
  await studio.getByRole("button", { name: "Wireframe", exact: true }).click()
  assert.ok(await studio.locator(".app.is-wireframe").count())
  await studio.getByRole("button", { name: "Mockup", exact: true }).click()
  assert.equal(await studio.locator(".app.is-wireframe").count(), 0)
  await studio.getByRole("button", { name: "Mobile preview", exact: true }).click()
  assert.ok(await studio.locator(".site-frame.mobile-frame").count())
  await studio.getByRole("button", { name: "Open menu" }).click()
  await studio.locator(".mobile-menu").getByRole("link", { name: "Destinations", exact: true }).click()
  await studio.waitForURL("**/destinations")
  evidence.push({ studioControlsAndNavigation: "PASS" })
  await studio.close()
  console.log(JSON.stringify(evidence, null, 2))
} finally {
  await browser.close()
}

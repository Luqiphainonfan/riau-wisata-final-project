// Exhaustive browser test of the public catalog: filters (all region x category pairs), search,
// pagination, empty results, reset, URL deep links, and card/DB consistency at three widths.
// Env: TEST_BASE_URL, PLAYWRIGHT_MODULE, CHROMIUM_PATH.
import assert from "node:assert/strict"

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright")
const base = process.env.TEST_BASE_URL
if (!base) throw new Error("Set TEST_BASE_URL")
const url = (p) => new URL(p, base).href
const get = async (p) => (await fetch(url(p))).json()
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"], executablePath: process.env.CHROMIUM_PATH || undefined })
let checks = 0
const ok = (width, what) => { checks++; console.log(`PASS ${width}px ${what}`) }

const [all, regions, categories] = await Promise.all([
  get("/api/destinations?limit=1000&depth=0&sort=name"),
  get("/api/regions?limit=1000&depth=0&sort=name"),
  get("/api/categories?limit=1000&depth=0&sort=name"),
])
const regionName = new Map(regions.docs.map((r) => [r.id, r.name]))
const categoryName = new Map(categories.docs.map((c) => [c.id, c.name]))
const expectedFor = ({ region, category, q } = {}) =>
  all.docs.filter((d) => (!region || d.region === region) && (!category || d.category === category) && (!q || d.name.toLowerCase().includes(q.toLowerCase())))

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
async function snapshot(page) {
  // The first paint is the server-rendered list; React attaches __reactProps$ on hydration, after which
  // the client applies URL filters and fetches. Wait for that cycle to finish before reading the page.
  await page.waitForFunction(() => {
    const el = document.querySelector("select")
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps$"))
  })
  // The URL filters are copied into state by an effect; wait until the controls show them, then let
  // the commit that starts the fetch (aria-busy=true) land before trusting aria-busy=false.
  await page.waitForFunction(() => {
    const p = new URLSearchParams(location.search)
    const [category, region] = document.querySelectorAll(".catalog-filters select")
    const synced = (select, value) =>
      !value || ![...select.options].some((o) => o.value === value) || select.value === value
    return synced(category, p.get("category")) && synced(region, p.get("region"))
  })
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)))
  await page.waitForLoadState("networkidle")
  await page.locator('[aria-busy="false"]').waitFor()
  const meta = await page.locator(".results-meta span").first().innerText()
  const cards = await page.locator(".destination-card").evaluateAll((els) =>
    els.map((el) => ({ name: el.querySelector("h2").textContent.trim(), eyebrow: el.querySelector(".eyebrow").textContent.trim() })))
  return { meta, cards, empty: await page.getByRole("heading", { name: "No destinations found" }).count() }
}
function assertView(view, expected, label) {
  assert.equal(view.meta, `${expected.length} destinations to discover`, `${label}: count text`)
  assert.equal(view.cards.length, Math.min(12, expected.length), `${label}: card count`)
  assert.equal(view.empty, expected.length ? 0 : 1, `${label}: empty state`)
  const names = new Set(expected.map((d) => d.name))
  const byName = new Map(expected.map((d) => [d.name, d]))
  for (const card of view.cards) {
    assert.ok(names.has(card.name), `${label}: unexpected card ${card.name}`)
    const d = byName.get(card.name)
    assert.equal(card.eyebrow, `${regionName.get(d.region)} · ${categoryName.get(d.category)}`, `${label}: card taxonomy for ${card.name}`)
  }
  if (expected.length <= 12) assert.deepEqual(new Set(view.cards.map((c) => c.name)), names, `${label}: all matches shown`)
}
const selects = (page) => page.locator(".catalog-filters select")
async function applyFilters(page, state, next) {
  if (state.category !== next.category) {
    await selects(page).nth(0).selectOption(String(next.category ?? ""))
    state.category = next.category
    await waitUrl(page, state)
  }
  if (state.region !== next.region) {
    await selects(page).nth(1).selectOption(String(next.region ?? ""))
    state.region = next.region
    await waitUrl(page, state)
  }
}
async function waitUrl(page, { region, category, q, page: n }) {
  const params = new URLSearchParams()
  if (q) params.set("q", q)
  if (region) params.set("region", String(region))
  if (category) params.set("category", String(category))
  if (n > 1) params.set("page", String(n))
  const expected = params.size ? `?${params}` : ""
  await page.waitForFunction((s) => location.search === s, expected, { timeout: 15000 })
}

try {
  assert.ok(all.totalDocs > 12, "dataset must exceed one page to test pagination")
  for (const width of [1440, 768, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.goto(url("/destinations"), { waitUntil: "networkidle" })
    assert.ok(await overflow(page), "catalog overflow")

    // No filters + pagination across the whole dataset
    assertView(await snapshot(page), expectedFor(), "no filters")
    const seen = []
    const pages = Math.ceil(all.totalDocs / 12)
    for (let n = 1; n <= pages; n++) {
      if (n > 1) {
        await page.getByRole("button", { name: "Next" }).click()
        await page.waitForFunction((p) => location.search.includes(`page=${p}`), n)
      }
      await page.getByText(`Page ${n} of ${pages}`).waitFor()
      const view = await snapshot(page)
      assert.equal(view.cards.length, n < pages ? 12 : all.totalDocs - 12 * (pages - 1), `page ${n} size`)
      seen.push(...view.cards.map((c) => c.name))
    }
    assert.equal(new Set(seen).size, all.totalDocs, "pagination shows every destination exactly once")
    assert.equal(await page.getByRole("button", { name: "Next" }).isDisabled(), true, "Next disabled on last page")
    await page.getByRole("button", { name: "Previous" }).click()
    await page.getByText(`Page ${pages - 1} of ${pages}`).waitFor()
    ok(width, `pagination covers all ${all.totalDocs} destinations over ${pages} pages with no duplicates`)

    // Filters: every region x category pair through the real selects
    await page.getByRole("button", { name: "Reset filters" }).click()
    await page.waitForFunction(() => location.search === "")
    const state = { region: undefined, category: undefined, q: "", page: 1 }
    const regionList = width === 1440 ? regions.docs : regions.docs.filter((_, i) => i % 3 === 0)
    let pairs = 0
    for (const r of regionList) {
      for (const c of categories.docs) {
        await applyFilters(page, state, { region: r.id, category: c.id })
        assertView(await snapshot(page), expectedFor({ region: r.id, category: c.id }), `${r.name}+${c.name}`)
        pairs++
      }
    }
    // single filters
    await applyFilters(page, state, { region: undefined, category: categories.docs[0].id })
    assertView(await snapshot(page), expectedFor({ category: categories.docs[0].id }), "category only")
    await applyFilters(page, state, { region: regions.docs[0].id, category: undefined })
    assertView(await snapshot(page), expectedFor({ region: regions.docs[0].id }), "region only")
    ok(width, `${pairs} region x category combinations + single filters match the database and card taxonomy`)

    // Empty combination (a region with zero records, if any) and search interplay
    const empty = regions.docs.find((r) => !all.docs.some((d) => d.region === r.id))
    if (empty) {
      await applyFilters(page, state, { region: empty.id, category: categories.docs[0].id })
      assertView(await snapshot(page), [], `empty region ${empty.name}`)
      await page.getByRole("button", { name: "Show all destinations" }).click()
      await page.waitForFunction(() => location.search === "")
      state.region = state.category = undefined
      assertView(await snapshot(page), expectedFor(), "after Show all destinations")
      ok(width, `empty result for "${empty.name}" shows the empty state and recovers`)
    } else {
      // No region without destinations: clear the filters in the UI so the search below starts from a clean state.
      await page.getByRole("button", { name: "Reset filters" }).click()
      await page.waitForFunction(() => location.search === "")
      state.region = state.category = undefined
    }
    const probe = all.docs.find((d) => /\s/.test(d.name))
    const term = probe.name.split(/\s+/)[0]
    await page.getByPlaceholder("Search by destination name").fill(term)
    state.q = term
    state.region = state.category = undefined
    await waitUrl(page, state)
    assertView(await snapshot(page), expectedFor({ q: term }), `search "${term}"`)
    await applyFilters(page, state, { region: probe.region, category: probe.category })
    assertView(await snapshot(page), expectedFor({ q: term, region: probe.region, category: probe.category }), "search + region + category")
    await page.getByPlaceholder("Search by destination name").fill("zz-no-such-place-q9")
    assertView(await (async () => { await page.getByRole("heading", { name: "No destinations found" }).waitFor(); return snapshot(page) })(), [], "search with no match")
    ok(width, "search combines with region and category; no-match search shows the empty state")

    // Reset and deep link restoration
    await page.getByRole("button", { name: "Reset filters" }).first().click()
    await page.waitForFunction(() => location.search === "")
    assertView(await snapshot(page), expectedFor(), "reset")
    const target = { region: probe.region, category: probe.category }
    await page.goto(url(`/destinations?region=${target.region}&category=${target.category}`), { waitUntil: "networkidle" })
    assertView(await snapshot(page), expectedFor(target), "deep link")
    assert.equal(await selects(page).nth(0).inputValue(), String(target.category))
    assert.equal(await selects(page).nth(1).inputValue(), String(target.region))
    await page.reload({ waitUntil: "networkidle" })
    assertView(await snapshot(page), expectedFor(target), "reload keeps filters")
    ok(width, "reset restores all destinations; deep link and reload restore both filters")

    // Malformed / unknown / out-of-range URL parameters must never reach the API as errors
    const real = all.docs[0]
    for (const [query, expectedFilter, expectedUrl] of [
      ["region=abc", {}, ""],
      ["category=abc", {}, ""],
      ["region=99999&category=99999", {}, ""],
      [`region=${real.region}&category=abc`, { region: real.region }, `?region=${real.region}`],
      [`region=abc&category=${real.category}`, { category: real.category }, `?category=${real.category}`],
      [`location=${encodeURIComponent(regionName.get(real.region))}`, { region: real.region }, null],
    ]) {
      await page.goto(url(`/destinations?${query}`), { waitUntil: "networkidle" })
      // The first paint shows the server-rendered total; wait for the filtered result to arrive.
      await page.getByText(`${expectedFor(expectedFilter).length} destinations to discover`).first().waitFor()
      const view = await snapshot(page)
      assert.equal(await page.locator(".notice.error").count(), 0, `${query}: no error banner`)
      assertView(view, expectedFor(expectedFilter), `url ${query}`)
      if (expectedUrl !== null) assert.equal(new URL(page.url()).search, expectedUrl, `${query}: URL cleaned`)
      assert.equal(await selects(page).nth(1).inputValue(), String(expectedFilter.region ?? ""), `${query}: region select matches state`)
      assert.equal(await selects(page).nth(0).inputValue(), String(expectedFilter.category ?? ""), `${query}: category select matches state`)
    }
    await page.goto(url("/destinations?page=999"), { waitUntil: "networkidle" })
    await page.getByText(`Page ${pages} of ${pages}`).waitFor()
    assert.equal((await snapshot(page)).cards.length, all.totalDocs - 12 * (pages - 1), "out-of-range page lands on the last page")
    for (const bad of ["page=0", "page=-2", "page=abc", "page=1.5"]) {
      await page.goto(url(`/destinations?${bad}`), { waitUntil: "networkidle" })
      assertView(await snapshot(page), expectedFor(), bad)
    }
    ok(width, "malformed region/category/page URL parameters are ignored or clamped without errors")

    // Public detail pages for every destination render with their own data
    if (width === 1440) {
      for (const d of all.docs) {
        const response = await page.goto(url(`/destinations/${d.slug}`), { waitUntil: "domcontentloaded" })
        assert.equal(response.status(), 200, d.slug)
        assert.equal((await page.locator("h1").first().textContent()).trim(), d.name, `detail heading ${d.slug}`)
      }
      ok(width, `all ${all.docs.length} detail pages render their own destination name`)
    }
    assert.deepEqual(errors, [], "no uncaught page errors")
    await page.close()
  }
} finally {
  await browser.close()
}
console.log(`\n${checks} catalog check groups passed`)

import test from "node:test"
import assert from "node:assert/strict"
import { destinationView, validUrl } from "../src/lib/destinations.ts"

test("legacy missing taxonomy and media do not crash public cards", () => {
  const record = destinationView({
    id: "test-only",
    name: "Fixture",
    slug: "fixture",
    summary: "Fixture summary",
    description: "Fixture description",
    region: null,
    category: null,
    image: null,
  })
  assert.equal(record.location, "Unassigned region")
  assert.equal(record.category, "Unassigned category")
  assert.equal(record.image, "")
})

test("public website links reject executable or malformed URLs", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,test", "not a URL"]) {
    assert.equal(validUrl(url), false)
  }
  assert.equal(validUrl("https://example.com"), true)
})

test("activityView maps an activity with count and tolerates a missing image", async () => {
  const { activityView } = await import("../src/lib/destinations.ts")
  const view = activityView({ id: "a1", slug: "nature", name: "Nature", summary: "S", image: null }, 3)
  assert.deepEqual(
    { slug: view.slug, count: view.count, image: view.image, description: view.description },
    { slug: "nature", count: 3, image: "", description: "" },
  )
})

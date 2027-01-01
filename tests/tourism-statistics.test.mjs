import test from "node:test"
import assert from "node:assert/strict"
import { includeUnassigned } from "../src/lib/tourism-statistics.ts"

test("empty collections have no invented statistics", () => {
  assert.deepEqual(includeUnassigned(0, []), [])
})

test("missing or dangling relationships remain accounted for", () => {
  const groups = [
    { label: "Pekanbaru", group: "Kabupaten/kota", count: 2 },
    { label: "Culture", group: "Category", count: 1 },
    { label: "Nature", group: "Category", count: 2 },
  ]
  const result = includeUnassigned(4, groups)
  assert.equal(groups.length, 3)
  for (const group of ["Kabupaten/kota", "Category"]) {
    assert.equal(result.filter((g) => g.group === group).reduce((sum, g) => sum + g.count, 0), 4)
  }
  assert.equal(result.find((g) => g.group === "Kabupaten/kota" && g.label === "Unassigned or unavailable").count, 2)
})

test("complete groups retain their actual zero counts", () => {
  const groups = [
    { label: "Pekanbaru", group: "Kabupaten/kota", count: 2 },
    { label: "Dumai", group: "Kabupaten/kota", count: 0 },
    { label: "Culture", group: "Category", count: 2 },
  ]
  assert.deepEqual(includeUnassigned(2, groups), groups)
})

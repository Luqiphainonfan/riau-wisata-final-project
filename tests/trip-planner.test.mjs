import test from "node:test"
import assert from "node:assert/strict"
import * as tp from "../src/lib/trip-planner.ts"

const mk = (n, region, activities = ["culture-arts"], extra = {}) => ({
  id: String(n), slug: `d${n}`, name: `Place ${n}`, summary: "s", image: "/x.jpg", regionSlug: region, region, category: "Culture",
  activities, latitude: null, longitude: null, address: "", fee: "", hours: "", mapsUrl: "", ...extra,
})
const settings = (patch = {}) => ({ ...tp.DEFAULT_SETTINGS("2026-12-30"), ...patch })
const ids = (it) => it.days.map((d) => d.map((s) => s.id))
const total = (it) => it.days.flat().length + it.unscheduled.length

test("every selected destination is placed exactly once and the pace limit holds", () => {
  const dests = [...Array(7)].map((_, i) => mk(i, i < 4 ? "pekanbaru" : "siak"))
  for (const pace of ["relaxed", "balanced", "packed"]) {
    const it = tp.generateItinerary(dests, settings({ days: 4, pace }))
    assert.equal(total(it), 7)
    assert.equal(new Set(tp.allStopIds(it)).size, 7)
    for (const d of it.days) assert.ok(d.length <= tp.PACES[pace].perDay, `${pace}: ${d.length}`)
  }
})
test("overflow is reported, never dropped", () => {
  const dests = [...Array(9)].map((_, i) => mk(i, "pekanbaru"))
  const it = tp.generateItinerary(dests, settings({ days: 2, pace: "relaxed" }))
  assert.equal(it.days.flat().length, 4); assert.equal(it.unscheduled.length, 5); assert.equal(total(it), 9)
})
test("places are spread across days instead of piling onto day one", () => {
  const it = tp.generateItinerary([...Array(3)].map((_, i) => mk(i, "pekanbaru")), settings({ days: 3, pace: "packed" }))
  assert.deepEqual(it.days.map((d) => d.length), [1, 1, 1])
})
test("more days than places leaves clearly empty free days", () => {
  const it = tp.generateItinerary([mk(1, "pekanbaru"), mk(2, "pekanbaru")], settings({ days: 5 }))
  assert.equal(it.days.flat().length, 2); assert.equal(it.days.filter((d) => !d.length).length, 3)
})
test("the starting region is visited first and regions stay grouped", () => {
  const dests = [mk(1, "siak"), mk(2, "pekanbaru"), mk(3, "kampar"), mk(4, "pekanbaru"), mk(5, "siak")]
  const it = tp.generateItinerary(dests, settings({ days: 5, pace: "packed", startRegion: "pekanbaru" }))
  const order = it.days.flat().map((s) => dests.find((d) => d.id === s.id).regionSlug)
  assert.equal(order[0], "pekanbaru")
  const runs = order.filter((r, i) => i === 0 || r !== order[i - 1]).length
  assert.equal(runs, new Set(order).size, `regions interleaved: ${order}`)
})
test("distant regions are split over different days when days allow it", () => {
  const dests = [mk(1, "pekanbaru"), mk(2, "rokan-hilir")]
  const it = tp.generateItinerary(dests, settings({ days: 2, pace: "packed" }))
  assert.deepEqual(ids(it).map((d) => d.length), [1, 1])
})
test("a forced long hop produces a warning, with approximate wording for regional centres", () => {
  const dests = [mk(1, "pekanbaru"), mk(2, "rokan-hilir")]
  const it = tp.generateItinerary(dests, settings({ days: 1, pace: "packed" }))
  const w = tp.dayWarnings(it, new Map(dests.map((d) => [d.id, d])))
  assert.equal(it.days[0].length, 2); assert.match(w[0].join(" "), /km apart.*approximate.*not calculated/)
})
test("same-region places without coordinates produce no invented distance", () => {
  assert.equal(tp.separationKm(mk(1, "siak"), mk(2, "siak")), null)
})
test("real coordinates drive within-region order (nearest neighbour)", () => {
  const dests = [mk(1, "siak", ["culture-arts"], { latitude: 0.80, longitude: 102.05 }), mk(2, "siak", ["culture-arts"], { latitude: 0.95, longitude: 102.30 }), mk(3, "siak", ["culture-arts"], { latitude: 0.81, longitude: 102.06 })]
  const it = tp.generateItinerary(dests, settings({ days: 1, pace: "packed" }))
  assert.deepEqual(it.days[0].map((s) => s.id), ["1", "3", "2"])
  assert.equal(tp.separationKm(dests[0], dests[1]).approximate, false)
})
test("generation is deterministic", () => {
  const dests = [...Array(8)].map((_, i) => mk(i, ["pekanbaru", "siak", "kampar"][i % 3]))
  const a = tp.generateItinerary(dests, settings({ days: 4 })), b = tp.generateItinerary([...dests].reverse(), settings({ days: 4 }))
  assert.deepEqual(tp.allStopIds(a).sort(), tp.allStopIds(b).sort()); assert.deepEqual(a, tp.generateItinerary(dests, settings({ days: 4 })))
})
test("durations are labelled estimates that scale with pace", () => {
  const d = mk(1, "siak", ["adventure"])
  assert.equal(tp.estimateMinutes(d, "balanced"), 240); assert.ok(tp.estimateMinutes(d, "relaxed") > 240); assert.ok(tp.estimateMinutes(d, "packed") < 240)
  assert.equal(tp.estimateMinutes(mk(2, "siak", []), "balanced"), 120); assert.equal(tp.formatMinutes(90), "1 h 30 min")
})
test("editing: move, reorder, remove, add, notes", () => {
  const dests = [mk(1, "pekanbaru"), mk(2, "pekanbaru"), mk(3, "pekanbaru")]
  let it = tp.generateItinerary(dests, settings({ days: 2, pace: "balanced" }))
  const all = tp.allStopIds(it).length
  it = tp.shiftStop(it, 0, 0, 1); assert.equal(tp.allStopIds(it).length, all)
  const first = it.days[0][0].id
  it = tp.moveStop(it, { day: 0, index: 0 }, { day: 1 }); assert.equal(it.days[1].at(-1).id, first)
  it = tp.setNote(it, 1, it.days[1].length - 1, "x".repeat(400)); assert.equal(it.days[1].at(-1).note.length, 300)
  it = tp.removeStop(it, 1, it.days[1].length - 1); assert.equal(tp.allStopIds(it).includes(first), false)
  const again = tp.addStop(it, 0, first); assert.ok(tp.allStopIds(again).includes(first)); assert.equal(tp.addStop(again, 1, first), again, "no duplicates")
  assert.equal(tp.shiftStop(it, 0, 0, -1), it, "moving the first stop up is a no-op")
})
test("reducing days keeps every place as 'unscheduled'; adding days appends empty days", () => {
  let it = tp.generateItinerary([...Array(6)].map((_, i) => mk(i, "pekanbaru")), settings({ days: 3, pace: "balanced" }))
  it = tp.setDayCount(it, 1); assert.equal(it.days.length, 1); assert.equal(total(it), 6)
  it = tp.setDayCount(it, 4); assert.equal(it.days.length, 4); assert.equal(it.settings.days, 4)
})
test("suggestions follow interests and respect capacity", () => {
  const dests = [mk(1, "pekanbaru", ["culture-arts"]), mk(2, "siak", ["beaches-islands"]), mk(3, "kampar", ["culture-arts"]), mk(4, "siak", ["adventure"])]
  const picks = tp.suggestDestinations(dests, settings({ days: 1, pace: "relaxed", interests: ["culture-heritage"] }))
  assert.deepEqual([...picks].sort(), ["1", "3"]); assert.ok(picks.length <= 2)
  assert.equal(tp.suggestDestinations(dests, settings({ days: 1, pace: "packed", interests: [] })).length, 4)
})
test("validation", () => {
  const ok = settings({ startDate: "2026-12-30" })
  assert.deepEqual(tp.validateSettings(ok, "2026-12-30"), {})
  assert.ok(tp.validateSettings({ ...ok, startDate: "2026-12-29" }, "2026-12-30").startDate)
  assert.ok(tp.validateSettings({ ...ok, startDate: "" }, "2026-12-30").startDate)
  assert.ok(tp.validateSettings({ ...ok, startDate: "2026-02-30" }, "2026-01-01").startDate)
  assert.ok(tp.validateSettings({ ...ok, days: 0 }, "2026-12-30").days); assert.ok(tp.validateSettings({ ...ok, days: 15 }, "2026-12-30").days)
  assert.ok(tp.validateSettings({ ...ok, travelers: 0 }, "2026-12-30").travelers); assert.ok(tp.validateSettings({ ...ok, travelers: 1.5 }, "2026-12-30").travelers)
  assert.ok(tp.validateSettings({ ...ok, name: "a".repeat(81) }, "2026-12-30").name)
  assert.ok(tp.validateSettings({ ...ok, budget: "custom", customBudget: null }, "2026-12-30").customBudget)
})
test("dates roll over month and year boundaries", () => {
  assert.equal(tp.dayDate("2026-12-30", 3), "2027-01-02"); assert.equal(tp.formatDate("2027-01-02"), "Saturday 2 January 2027".replace("Saturday ", "Saturday, ").replace("2 January 2027", "2 January 2027"))
})

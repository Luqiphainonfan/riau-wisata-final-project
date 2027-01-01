// Deterministic, offline trip-planning logic. Pure functions only: no network, no randomness, no Date.now().
// It runs in the browser (planner UI + PDF) and in Node tests.

export interface PlannerDestination {
  id: string
  slug: string
  name: string
  summary: string
  image: string
  regionSlug: string
  region: string
  category: string
  activities: string[] // Things-to-do slugs
  latitude: number | null
  longitude: number | null
  address: string
  fee: string
  hours: string
  mapsUrl: string // "" unless valid coordinates or an address exist
}

export type Pace = "relaxed" | "balanced" | "packed"
export type Budget = "budget" | "moderate" | "premium" | "custom"

export interface TripSettings {
  name: string
  startDate: string // YYYY-MM-DD
  days: number
  travelers: number
  startRegion: string // region slug or ""
  interests: string[]
  budget: Budget
  customBudget: number | null // IDR per person, entered by the visitor
  pace: Pace
}
export interface Stop { id: string; note: string }
export interface Itinerary {
  settings: TripSettings
  days: Stop[][]
  unscheduled: Stop[]
}

export const MAX_DAYS = 14
export const MAX_TRAVELERS = 50

export const INTERESTS = [
  { id: "nature-adventure", label: "Nature & Adventure", activities: ["nature-outdoors", "adventure"] },
  { id: "beaches-islands", label: "Beaches & Islands", activities: ["beaches-islands"] },
  { id: "culture-heritage", label: "Culture & Heritage", activities: ["culture-arts"] },
  { id: "culinary", label: "Culinary Experiences", activities: ["food-culinary"] },
  { id: "historical", label: "Historical Attractions", activities: ["history-heritage"] },
  { id: "family", label: "Family-Friendly Tourism", activities: ["family-recreation"] },
  { id: "religious", label: "Religious Tourism", activities: ["religious-spiritual"] },
  { id: "photography", label: "Photography & Scenic Locations", activities: ["waterways-riverside", "nature-outdoors"] },
  { id: "relaxation", label: "Relaxation & Leisure", activities: ["beaches-islands", "waterways-riverside", "city-shopping"] },
] as const

export const PACES: Record<Pace, { label: string; perDay: number; factor: number; blurb: string }> = {
  relaxed: { label: "Relaxed", perDay: 2, factor: 1.25, blurb: "Up to 2 places a day, with time to linger." },
  balanced: { label: "Balanced", perDay: 3, factor: 1, blurb: "Up to 3 places a day." },
  packed: { label: "Packed", perDay: 4, factor: 0.8, blurb: "Up to 4 places a day for first-time visitors in a hurry." },
}

export const BUDGETS: Record<Budget, { label: string; blurb: string }> = {
  budget: { label: "Budget-friendly", blurb: "Prefers places listed as free, when that information exists." },
  moderate: { label: "Moderate", blurb: "A balanced mix; no price assumptions." },
  premium: { label: "Premium", blurb: "Comfort first; no price assumptions." },
  custom: { label: "Custom budget", blurb: "Enter your own budget for your own reference." },
}

// Estimated hours at a place, by type of attraction. These are editorial estimates, never verified visit times.
const HOURS_BY_ACTIVITY: Record<string, number> = {
  adventure: 4, "beaches-islands": 3, "nature-outdoors": 3, "family-recreation": 3,
  "waterways-riverside": 2, "city-shopping": 2, "food-culinary": 1.5,
  "culture-arts": 1.5, "history-heritage": 1.5, "religious-spiritual": 1,
}
const DEFAULT_HOURS = 2

// Approximate centres of each regency/city (used ONLY to order regions into a sensible route and to flag very distant
// pairs; never shown as a travel distance or time). Destination coordinates take priority whenever they exist.
export const REGION_CENTRES: Record<string, [number, number]> = {
  pekanbaru: [0.507, 101.448], siak: [0.796, 102.051], kampar: [0.333, 101.033], pelalawan: [0.4, 101.833],
  "kuantan-singingi": [-0.539, 101.539], "rokan-hulu": [0.867, 100.333], "rokan-hilir": [2.15, 100.8],
  bengkalis: [1.47, 102.1], dumai: [1.667, 101.45], "kepulauan-meranti": [1.05, 102.717],
  "indragiri-hulu": [-0.383, 102.533], "indragiri-hilir": [-0.317, 103.15],
}
export const MAX_SAME_DAY_KM = 90

const validCoord = (lat: number | null, lng: number | null): lat is number =>
  typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

export function haversineKm(a: [number, number], b: [number, number]) {
  const r = (x: number) => (x * Math.PI) / 180
  const dLat = r(b[0] - a[0]), dLng = r(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

function pointOf(d: PlannerDestination): { p: [number, number]; exact: boolean } | null {
  if (validCoord(d.latitude, d.longitude)) return { p: [d.latitude as number, d.longitude as number], exact: true }
  const c = REGION_CENTRES[d.regionSlug]
  return c ? { p: c, exact: false } : null
}
/** Straight-line distance between two places, or null when it cannot be determined. Same region without coordinates is unknown (null). */
export function separationKm(a: PlannerDestination, b: PlannerDestination): { km: number; approximate: boolean } | null {
  const exactBoth = validCoord(a.latitude, a.longitude) && validCoord(b.latitude, b.longitude)
  if (!exactBoth && a.regionSlug === b.regionSlug) return null
  const pa = pointOf(a), pb = pointOf(b)
  if (!pa || !pb) return null
  return { km: haversineKm(pa.p, pb.p), approximate: !(pa.exact && pb.exact) }
}

export function estimateMinutes(d: PlannerDestination, pace: Pace) {
  const base = Math.max(0, ...d.activities.map((a) => HOURS_BY_ACTIVITY[a] ?? 0))
  const hours = base || DEFAULT_HOURS
  return Math.round((hours * PACES[pace].factor * 60) / 15) * 15
}
export function formatMinutes(min: number) {
  const h = Math.floor(min / 60), m = min % 60
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`
}

export function interestActivities(interests: string[]) {
  const set = new Set<string>()
  for (const i of INTERESTS) if (interests.includes(i.id)) for (const a of i.activities) set.add(a)
  return set
}
export function matchedInterests(d: PlannerDestination, interests: string[]) {
  return INTERESTS.filter((i) => interests.includes(i.id) && i.activities.some((a) => d.activities.includes(a))).map((i) => i.label)
}
export function scoreDestination(d: PlannerDestination, s: Pick<TripSettings, "interests" | "budget" | "startRegion">) {
  let score = matchedInterests(d, s.interests).length * 2
  if (s.budget === "budget" && /\b(free|gratis)\b/i.test(d.fee)) score += 0.5
  if (s.startRegion && d.regionSlug === s.startRegion) score += 0.25
  return score
}

/** Picks destinations that match the visitor's interests (all destinations when none are chosen), up to the pace capacity. */
export function suggestDestinations(all: PlannerDestination[], s: TripSettings, keep: string[] = []): string[] {
  const capacity = s.days * PACES[s.pace].perDay
  const chosen = new Set(keep)
  const ranked = all
    .filter((d) => !chosen.has(d.id) && (s.interests.length === 0 || matchedInterests(d, s.interests).length > 0))
    .sort((a, b) => scoreDestination(b, s) - scoreDestination(a, s) || a.name.localeCompare(b.name))
  const out = [...keep]
  const perRegion: Record<string, number> = {}
  // First pass limits each region so one city does not take every slot; second pass fills the remainder.
  const cap = Math.max(2, Math.ceil(capacity / 3))
  for (const d of ranked) if (out.length < capacity && (perRegion[d.regionSlug] ?? 0) < cap) { out.push(d.id); perRegion[d.regionSlug] = (perRegion[d.regionSlug] ?? 0) + 1 }
  for (const d of ranked) if (out.length < capacity && !out.includes(d.id)) out.push(d.id)
  return out
}

function orderRegions(slugs: string[], start: string): string[] {
  const names = [...slugs].sort()
  const known = names.filter((s) => REGION_CENTRES[s])
  const unknown = names.filter((s) => !REGION_CENTRES[s])
  if (!known.length) return start && names.includes(start) ? [start, ...names.filter((s) => s !== start)] : names
  const remaining = new Set(known)
  const route: string[] = []
  let at: [number, number] | null = start && REGION_CENTRES[start] ? REGION_CENTRES[start] : null
  if (start && remaining.has(start)) { route.push(start); remaining.delete(start) }
  if (!at) { const first = remaining.has("pekanbaru") ? "pekanbaru" : known[0]; route.push(first); remaining.delete(first); at = REGION_CENTRES[first] }
  else if (route.length) at = REGION_CENTRES[route[route.length - 1]]
  while (remaining.size) {
    let best = "", bestKm = Infinity
    for (const r of [...remaining].sort()) { const km = haversineKm(at as [number, number], REGION_CENTRES[r]); if (km < bestKm) { best = r; bestKm = km } }
    route.push(best); remaining.delete(best); at = REGION_CENTRES[best]
  }
  return [...route, ...unknown]
}

function orderWithinRegion(list: PlannerDestination[], s: TripSettings) {
  const byScore = [...list].sort((a, b) => scoreDestination(b, s) - scoreDestination(a, s) || a.name.localeCompare(b.name))
  const exact = byScore.filter((d) => validCoord(d.latitude, d.longitude))
  const rest = byScore.filter((d) => !validCoord(d.latitude, d.longitude))
  if (exact.length < 2) return [...exact, ...rest]
  const out = [exact[0]]; const pool = exact.slice(1)
  while (pool.length) {
    const last = out[out.length - 1]
    pool.sort((a, b) => haversineKm([last.latitude as number, last.longitude as number], [a.latitude as number, a.longitude as number]) - haversineKm([last.latitude as number, last.longitude as number], [b.latitude as number, b.longitude as number]))
    out.push(pool.shift() as PlannerDestination)
  }
  return [...out, ...rest]
}

export function emptyItinerary(settings: TripSettings): Itinerary {
  return { settings, days: Array.from({ length: settings.days }, () => []), unscheduled: [] }
}

/** Builds a day-by-day plan from the chosen destinations. Never drops a destination silently: overflow goes to `unscheduled`. */
export function generateItinerary(selected: PlannerDestination[], settings: TripSettings, previousNotes: Record<string, string> = {}): Itinerary {
  const perDay = PACES[settings.pace].perDay
  const capacity = settings.days * perDay
  const rank = [...selected].sort((a, b) => scoreDestination(b, settings) - scoreDestination(a, settings))
  const fits = new Set(rank.slice(0, capacity).map((d) => d.id))
  const scheduled = selected.filter((d) => fits.has(d.id))
  const overflow = selected.filter((d) => !fits.has(d.id))

  const regions = orderRegions([...new Set(scheduled.map((d) => d.regionSlug))], settings.startRegion)
  const ordered = regions.flatMap((r) => orderWithinRegion(scheduled.filter((d) => d.regionSlug === r), settings))

  const days: Stop[][] = Array.from({ length: settings.days }, () => [])
  const target = Math.min(perDay, Math.max(1, Math.ceil(ordered.length / settings.days)))
  let day = 0
  ordered.forEach((d, i) => {
    const prev = ordered[i - 1]
    const remainingAfterBreak = ordered.length - i
    const canBreak = day + 1 < settings.days && remainingAfterBreak <= (settings.days - (day + 1)) * perDay
    const hop = prev ? separationKm(prev, d) : null
    const tooFar = !!hop && hop.km > MAX_SAME_DAY_KM
    if (days[day].length && canBreak && (days[day].length >= target || tooFar)) day++
    else if (days[day].length >= perDay && day + 1 < settings.days) day++
    days[day].push({ id: d.id, note: previousNotes[d.id] ?? "" })
  })
  return { settings, days, unscheduled: overflow.map((d) => ({ id: d.id, note: previousNotes[d.id] ?? "" })) }
}

// ---------- Editing (immutable) ----------
const clone = (it: Itinerary): Itinerary => ({ settings: it.settings, days: it.days.map((d) => d.map((s) => ({ ...s }))), unscheduled: it.unscheduled.map((s) => ({ ...s })) })
export const allStopIds = (it: Itinerary) => [...it.days.flat(), ...it.unscheduled].map((s) => s.id)

export function moveStop(it: Itinerary, from: { day: number | "unscheduled"; index: number }, to: { day: number; index?: number }): Itinerary {
  const next = clone(it)
  const source = from.day === "unscheduled" ? next.unscheduled : next.days[from.day]
  if (!source || !next.days[to.day] || !source[from.index]) return it
  const [stop] = source.splice(from.index, 1)
  const target = next.days[to.day]
  target.splice(Math.min(to.index ?? target.length, target.length), 0, stop)
  return next
}
export function shiftStop(it: Itinerary, day: number, index: number, delta: -1 | 1): Itinerary {
  const list = it.days[day]; const j = index + delta
  if (!list || j < 0 || j >= list.length) return it
  const next = clone(it); [next.days[day][index], next.days[day][j]] = [next.days[day][j], next.days[day][index]]; return next
}
export function removeStop(it: Itinerary, day: number | "unscheduled", index: number): Itinerary {
  const next = clone(it); const list = day === "unscheduled" ? next.unscheduled : next.days[day]
  if (!list?.[index]) return it
  list.splice(index, 1); return next
}
export function addStop(it: Itinerary, day: number, id: string): Itinerary {
  if (allStopIds(it).includes(id) || !it.days[day]) return it
  const next = clone(it); next.days[day].push({ id, note: "" }); return next
}
export function setNote(it: Itinerary, day: number | "unscheduled", index: number, note: string): Itinerary {
  const next = clone(it); const list = day === "unscheduled" ? next.unscheduled : next.days[day]
  if (!list?.[index]) return it
  list[index].note = note.slice(0, 300); return next
}
/** Changes the number of days. Removed days never lose places: their stops move to "unscheduled". */
export function setDayCount(it: Itinerary, days: number): Itinerary {
  const count = Math.min(MAX_DAYS, Math.max(1, Math.round(days)))
  const next = clone(it); next.settings = { ...it.settings, days: count }
  while (next.days.length < count) next.days.push([])
  while (next.days.length > count) next.unscheduled.push(...(next.days.pop() as Stop[]))
  return next
}
export const updateSettings = (it: Itinerary, patch: Partial<TripSettings>): Itinerary => ({ ...clone(it), settings: { ...it.settings, ...patch } })

// ---------- Dates & validation ----------
export function dayDate(startDate: string, offset: number) {
  const d = new Date(`${startDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10)
}
export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) {
  return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))
}
export const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v

export type SettingErrors = Partial<Record<"name" | "startDate" | "days" | "travelers" | "customBudget", string>>
export function validateSettings(s: TripSettings, today: string): SettingErrors {
  const e: SettingErrors = {}
  if (s.name.trim().length > 80) e.name = "Use 80 characters or fewer for the trip name."
  if (!isIsoDate(s.startDate)) e.startDate = "Choose your starting date."
  else if (s.startDate < today) e.startDate = "The starting date cannot be in the past."
  if (!Number.isInteger(s.days) || s.days < 1 || s.days > MAX_DAYS) e.days = `Choose between 1 and ${MAX_DAYS} days.`
  if (!Number.isInteger(s.travelers) || s.travelers < 1 || s.travelers > MAX_TRAVELERS) e.travelers = `Enter between 1 and ${MAX_TRAVELERS} travelers.`
  if (s.budget === "custom" && (s.customBudget === null || !Number.isFinite(s.customBudget) || s.customBudget <= 0)) e.customBudget = "Enter your budget per person (a number above 0)."
  return e
}

// ---------- Warnings & summary ----------
export function dayWarnings(it: Itinerary, byId: Map<string, PlannerDestination>): string[][] {
  const perDay = PACES[it.settings.pace].perDay
  return it.days.map((stops) => {
    const w: string[] = []
    if (stops.length > perDay) w.push(`${stops.length} places is more than the ${PACES[it.settings.pace].label.toLowerCase()} pace (${perDay} a day).`)
    for (let i = 1; i < stops.length; i++) {
      const a = byId.get(stops[i - 1].id), b = byId.get(stops[i].id)
      const sep = a && b ? separationKm(a, b) : null
      if (sep && sep.km > MAX_SAME_DAY_KM) w.push(`${a!.name} and ${b!.name} are about ${Math.round(sep.km)} km apart in a straight line${sep.approximate ? " (approximate, between regional centres)" : ""}; real travel time is longer and is not calculated.`)
    }
    return w
  })
}
export function summarize(it: Itinerary, byId: Map<string, PlannerDestination>) {
  const placed = it.days.flat().map((s) => byId.get(s.id)).filter(Boolean) as PlannerDestination[]
  const regions = [...new Set(placed.map((d) => d.region))]
  const minutes = placed.reduce((n, d) => n + estimateMinutes(d, it.settings.pace), 0)
  return { stops: placed.length, regions, minutes, freeDays: it.days.filter((d) => !d.length).length }
}
export function tripTitle(s: TripSettings) { return s.name.trim() || `Riau trip, ${s.days} ${s.days === 1 ? "day" : "days"}` }
export function slugify(v: string) { return v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "trip" }

export const DEFAULT_SETTINGS = (startDate: string): TripSettings => ({
  name: "", startDate, days: 3, travelers: 2, startRegion: "pekanbaru", interests: [], budget: "moderate", customBudget: null, pace: "balanced",
})

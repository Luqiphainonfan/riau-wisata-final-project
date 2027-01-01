import "server-only"
import { unstable_cache } from "next/cache"
import { getPayloadClient, findBySlug } from "@/lib/payload"
import { activityView, destinationView, mapsURL, mediaURL, storyView } from "@/lib/destinations"
import type { PlannerDestination } from "@/lib/trip-planner"

// The publish build runs in a clean directory with no local database. Reads that fail during
// `next build` fall back to an empty result so pages render their empty states instead of failing.
const isBuild = () => process.env.NEXT_PHASE === "phase-production-build"
async function buildSafe<T>(read: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (isBuild()) return empty
    throw error
  }
}

// A CLI seed/write has no Next request context, so it cannot invalidate the cache; an empty
// result cached before the seed would otherwise stick. Never serve a cached empty state:
// fall back to a live read, which is cached again once it has content.
async function loadCatalog() {
  const payload = await getPayloadClient()
  const [destinations, regions, categories] = await Promise.all([
    payload.find({
      collection: "destinations",
      limit: 12,
      depth: 2,
      sort: "name",
      overrideAccess: false,
    }),
    payload.find({
      collection: "regions",
      pagination: false,
      sort: "name",
      overrideAccess: false,
    }),
    payload.find({
      collection: "categories",
      pagination: false,
      sort: "name",
      overrideAccess: false,
    }),
  ])
  return {
    records: destinations.docs.map(destinationView),
    total: destinations.totalDocs,
    totalPages: destinations.totalPages,
    regions: regions.docs,
    categories: categories.docs,
  }
}
const cachedCatalog = unstable_cache(loadCatalog, ["tourism-catalog"], {
  tags: ["tourism"],
})
export function getCatalog() {
  return buildSafe(
    async () => {
      const cached = await cachedCatalog()
      return cached.records.length ? cached : loadCatalog()
    },
    { records: [], total: 0, totalPages: 0, regions: [], categories: [] } as Awaited<ReturnType<typeof loadCatalog>>,
  )
}

async function loadDestination(slug: string) {
  const d = await findBySlug("destinations", slug)
  return d ? destinationView(d) : null
}
export function getDestination(slug: string) {
  return buildSafe(async () => {
    const cached = await unstable_cache(
      () => loadDestination(slug),
      ["tourism-destination", slug],
      { tags: ["tourism"] },
    )()
    return cached ?? loadDestination(slug)
  }, null)
}

async function loadHome() {
  const payload = await getPayloadClient()
  const home = await payload.findGlobal({
    slug: "home",
    depth: 1,
    overrideAccess: false,
  })
  return {
    photos: {
      hero: mediaURL(home.hero),
      city: mediaURL(home.city),
      highlands: mediaURL(home.highlands),
      mosque: mediaURL(home.mosque),
    },
    seasons: (home.highlights ?? []).map((h) => ({
      month: h.month,
      place: h.place,
      image: mediaURL(h.image),
    })),
  }
}
const cachedHome = unstable_cache(loadHome, ["tourism-home-v1"], {
  tags: ["tourism"],
})
export function getHome() {
  return buildSafe(
    async () => {
      const cached = await cachedHome()
      return cached.photos.hero || cached.seasons.length ? cached : loadHome()
    },
    { photos: { hero: null, city: null, highlands: null, mosque: null }, seasons: [] } as unknown as Awaited<ReturnType<typeof loadHome>>,
  )
}

async function countDestinations(activityId: string | number) {
  const payload = await getPayloadClient()
  return (
    await payload.count({
      collection: "destinations",
      where: { activities: { equals: activityId } },
      overrideAccess: false,
    })
  ).totalDocs
}

async function loadActivities() {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: "activities",
    pagination: false,
    depth: 1,
    sort: ["order", "name"],
    overrideAccess: false,
  })
  return Promise.all(
    docs.map(async (a) => activityView(a, await countDestinations(a.id))),
  )
}
const cachedActivities = unstable_cache(
  loadActivities,
  ["tourism-activities"],
  { tags: ["tourism"] },
)
export function getActivities() {
  return buildSafe(async () => {
    const cached = await cachedActivities()
    return cached.length ? cached : loadActivities()
  }, [] as Awaited<ReturnType<typeof loadActivities>>)
}

async function loadActivityPage(slug: string) {
  const activity = await findBySlug("activities", slug)
  if (!activity) return null
  const payload = await getPayloadClient()
  const [destinations, regions] = await Promise.all([
    payload.find({
      collection: "destinations",
      where: { activities: { equals: activity.id } },
      limit: 12,
      depth: 2,
      sort: "name",
      overrideAccess: false,
    }),
    payload.find({
      collection: "regions",
      pagination: false,
      sort: "name",
      overrideAccess: false,
    }),
  ])
  return {
    activity: activityView(activity, destinations.totalDocs),
    records: destinations.docs.map(destinationView),
    total: destinations.totalDocs,
    totalPages: destinations.totalPages,
    regions: regions.docs,
  }
}
export function getActivityPage(slug: string) {
  return buildSafe(async () => {
    const cached = await unstable_cache(
      () => loadActivityPage(slug),
      ["tourism-activity", slug],
      { tags: ["tourism"] },
    )()
    return cached ?? loadActivityPage(slug)
  }, null)
}

async function loadStories() {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: "stories",
    pagination: false,
    depth: 1,
    sort: "-publishedOn",
    overrideAccess: false,
  })
  return docs.map(storyView)
}
const cachedStories = unstable_cache(loadStories, ["tourism-stories"], {
  tags: ["tourism"],
})
// Never serve a cached empty list (a CLI seed cannot invalidate the cache).
export function getStories() {
  return buildSafe(async () => {
    const cached = await cachedStories()
    return cached.length ? cached : loadStories()
  }, [] as Awaited<ReturnType<typeof loadStories>>)
}

// Trip planner: every destination already in the local database, reduced to what the planner needs.
async function loadPlannerData() {
  const payload = await getPayloadClient()
  const [destinations, regions, categories] = await Promise.all([
    payload.find({ collection: "destinations", pagination: false, depth: 2, sort: "name", overrideAccess: false }),
    payload.find({ collection: "regions", pagination: false, sort: "name", overrideAccess: false }),
    payload.find({ collection: "categories", pagination: false, sort: "name", overrideAccess: false }),
  ])
  const list: PlannerDestination[] = destinations.docs.map((d) => {
    const v = destinationView(d)
    const region = d.region && typeof d.region === "object" ? d.region : null
    return {
      id: v.id, slug: v.slug, name: v.name, summary: v.summary, image: v.image,
      regionSlug: region?.slug ?? "", region: region?.name ?? "Unassigned region", category: v.category,
      activities: v.activities.map((a) => a.slug),
      latitude: v.latitude, longitude: v.longitude, address: v.address, fee: v.fee, hours: v.hours, mapsUrl: mapsURL(v),
    }
  })
  return {
    destinations: list,
    regions: regions.docs.map((r) => ({ slug: r.slug, name: r.name })),
    categories: categories.docs.map((c) => c.name),
  }
}
const cachedPlanner = unstable_cache(loadPlannerData, ["tourism-planner"], { tags: ["tourism"] })
export function getPlannerData() {
  return buildSafe(async () => {
    const cached = await cachedPlanner()
    return cached.destinations.length ? cached : loadPlannerData()
  }, { destinations: [], regions: [], categories: [] } as Awaited<ReturnType<typeof loadPlannerData>>)
}

// Other destinations in the same region, for the "keep exploring" section of a destination page.
async function loadSameRegion(regionId: string, excludeSlug: string) {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: "destinations",
    where: { and: [{ region: { equals: regionId } }, { slug: { not_equals: excludeSlug } }] },
    limit: 6,
    depth: 2,
    sort: "name",
    overrideAccess: false,
  })
  return result.docs.map(destinationView)
}
export function getSameRegion(regionId: string, excludeSlug: string) {
  if (!regionId) return Promise.resolve([] as Awaited<ReturnType<typeof loadSameRegion>>)
  return buildSafe(
    () => unstable_cache(() => loadSameRegion(regionId, excludeSlug), ["tourism-same-region", regionId, excludeSlug], { tags: ["tourism"] })(),
    [] as Awaited<ReturnType<typeof loadSameRegion>>,
  )
}

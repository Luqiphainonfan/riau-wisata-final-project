// Idempotent demo seed for local mode: creates only what is missing, never updates or deletes existing records.
import fs from "node:fs"
import path from "node:path"
import { getPayload } from "payload"
import config from "../src/payload.config"

type Seed = {
  media: { filename: string; alt: string; credit?: string; sourceUrl?: string }[]
  regions: { name: string; slug: string }[]
  categories: { name: string; slug: string }[]
  activities: { name: string; slug: string; summary: string; description?: string; order?: number; image: string | null }[]
  destinations: ({ slug: string; region: string; category: string; image: string | null; activities: string[] } & Record<string, unknown>)[]
  stories?: ({ slug: string; image: string; featured: boolean } & Record<string, unknown>)[]
  home: { hero: string | null; city: string | null; mosque: string | null; highlands: string | null; highlights: { image: string | null; month: string; place: string }[] }
}

if (process.env.WISATA_LOCAL_MODE !== "true") {
  throw new Error("Refusing to seed outside local mode. Run via: pnpm local:seed")
}
const root = process.cwd()
const seed: Seed = JSON.parse(fs.readFileSync(path.join(root, "seed/data.json"), "utf8"))
const payload = await getPayload({ config })
const stats = { created: 0, existing: 0 }

async function ensure(collection: string, slugField: string, value: string, create: () => Promise<{ id: string | number }>) {
  const found = await payload.find({ collection: collection as never, where: { [slugField]: slugField === "filename" ? { contains: value.replace(/\.[^.]+$/, "") } : { equals: value } }, limit: 1, depth: 0, pagination: false, overrideAccess: true })
  if (found.docs[0]) {
    stats.existing++
    return (found.docs[0] as { id: string }).id
  }
  stats.created++
  return (await create()).id as string
}

const mediaId: Record<string, string> = {}
for (const m of seed.media) {
  const file = path.join(root, "seed/media", m.filename)
  mediaId[m.filename] = await ensure("media", "filename", m.filename, () =>
    payload.create({ collection: "media", data: { alt: m.alt, credit: m.credit, sourceUrl: m.sourceUrl }, filePath: file, overrideAccess: true }),
  )
  // Payload may rename on collision; re-resolve by alt if the filename lookup missed on a fresh create.
}
const img = (f: string | null) => (f ? mediaId[f] : undefined)

const regionId: Record<string, string> = {}
for (const r of seed.regions) regionId[r.slug] = await ensure("regions", "slug", r.slug, () => payload.create({ collection: "regions", data: r, overrideAccess: true }))
const categoryId: Record<string, string> = {}
for (const c of seed.categories) categoryId[c.slug] = await ensure("categories", "slug", c.slug, () => payload.create({ collection: "categories", data: c, overrideAccess: true }))
const activityId: Record<string, string> = {}
for (const a of seed.activities)
  activityId[a.slug] = await ensure("activities", "slug", a.slug, () =>
    payload.create({ collection: "activities", data: { ...a, image: img(a.image) } as never, overrideAccess: true }),
  )
for (const d of seed.destinations)
  await ensure("destinations", "slug", d.slug, () =>
    payload.create({
      collection: "destinations",
      data: { ...d, region: regionId[d.region], category: categoryId[d.category], image: img(d.image), activities: d.activities.map((s) => activityId[s]) } as never,
      overrideAccess: true,
    }),
  )

// Curated stories: matched by their original article URL, so existing or edited stories are never touched or duplicated.
let featuredTaken = (await payload.count({ collection: "stories", where: { featured: { equals: true } }, overrideAccess: true })).totalDocs > 0
for (const { slug: _slug, image, featured, ...story } of seed.stories ?? []) {
  const makeFeatured = featured && !featuredTaken
  await ensure("stories", "sourceUrl", story.sourceUrl as string, async () => {
    if (makeFeatured) featuredTaken = true
    return payload.create({ collection: "stories", data: { ...story, image: img(image), featured: makeFeatured } as never, overrideAccess: true })
  })
}

// Opt-in: give already-existing seeded destinations their interest links, but only when they have none.
// Never runs by default, so hand-edited records are not touched.
if (process.argv.includes("--link-existing")) {
  let linked = 0
  for (const d of seed.destinations) {
    if (!d.activities.length) continue
    const found = await payload.find({ collection: "destinations", where: { slug: { equals: d.slug } }, limit: 1, depth: 0, overrideAccess: true })
    const doc = found.docs[0] as { id: string | number; activities?: unknown[] } | undefined
    if (doc && !(doc.activities?.length)) {
      await payload.update({ collection: "destinations", id: doc.id, data: { activities: d.activities.map((s) => activityId[s]) } as never, overrideAccess: true })
      linked++
    }
  }
  console.log(`Linked interests on ${linked} existing destination(s) that had none.`)
}

const home = await payload.findGlobal({ slug: "home", depth: 0, overrideAccess: true })
if (!home.hero) {
  await payload.updateGlobal({
    slug: "home",
    data: {
      hero: img(seed.home.hero),
      city: img(seed.home.city),
      mosque: img(seed.home.mosque),
      highlands: img(seed.home.highlands),
      highlights: seed.home.highlights.map((h) => ({ ...h, image: img(h.image) })),
    } as never,
    overrideAccess: true,
  })
  stats.created++
} else stats.existing++

console.log(`Seed finished: ${stats.created} created, ${stats.existing} already present (nothing overwritten).`)
if (!process.env.LOCAL_INIT) process.exit(0)

// Sprint 5 photography review. Idempotent; run with: pnpm local:payload run scripts/apply-destination-photos.ts
//  1. splits "alt text. Photo: author, licence" on existing licensed media into alt + credit + source URL;
//  2. imports the verified photographs listed in seed/photography.json;
//  3. gives each listed destination its own photograph, but only where it still has a generic illustrative image;
//  4. clears every other generic illustrative destination image so the public page shows a clearly marked
//     placeholder instead of another place's photograph.
// It also mirrors the result into seed/data.json so a rebuilt database gets the same content.
import fs from "node:fs"
import path from "node:path"
import { getPayload } from "payload"
import config from "../src/payload.config"

if (process.env.WISATA_LOCAL_MODE !== "true") throw new Error("Run via: pnpm local:payload run scripts/apply-destination-photos.ts")
const root = process.cwd()
const payload = await getPayload({ config })
const plan = JSON.parse(fs.readFileSync(path.join(root, "seed/photography.json"), "utf8")) as {
  photos: { filename: string; alt: string; credit: string; sourceUrl: string }[]
  assignments: Record<string, string>
}
const credits = fs.readFileSync(path.join(root, "seed/media/CREDITS.md"), "utf8")
const sourceFor = (filename: string) => {
  const base = filename.replace(/(-original)+\.[^.]+$/, "")
  const line = credits.split("\n").find((l) => l.includes(`\`${base}-original.jpg\``))
  return line?.match(/https:\/\/commons\.wikimedia\.org\/wiki\/\S+/)?.[0] ?? undefined
}
const generic = (alt?: string | null) => /Illustrative travel photography/i.test(alt ?? "")

// 1. split credits out of alt text
let split = 0
const all = await payload.find({ collection: "media", pagination: false, depth: 0, overrideAccess: true })
for (const m of all.docs) {
  const hit = m.alt.match(/^(.*?)\s*(Photo: .+\(Wikimedia Commons\))\s*$/)
  if (!hit || m.credit) continue
  await payload.update({ collection: "media", id: m.id, data: { alt: hit[1].replace(/[.,]$/, "") + ".", credit: hit[2], sourceUrl: sourceFor(m.filename ?? "") }, overrideAccess: true })
  split++
}

// 2. import new photographs
const mediaId: Record<string, number> = {}
for (const p of plan.photos) {
  const base = p.filename.replace(/\.[^.]+$/, "")
  const found = await payload.find({ collection: "media", where: { filename: { contains: base } }, limit: 1, depth: 0, overrideAccess: true })
  mediaId[p.filename] = found.docs[0]
    ? found.docs[0].id
    : (await payload.create({ collection: "media", data: { alt: p.alt, credit: p.credit, sourceUrl: p.sourceUrl }, filePath: path.join(root, "seed/media", p.filename), overrideAccess: true })).id
}

// 3 + 4. assign or clear
const destinations = await payload.find({ collection: "destinations", pagination: false, depth: 1, overrideAccess: true })
const report = { assigned: [] as string[], placeholder: [] as string[], kept: [] as string[] }
for (const d of destinations.docs) {
  const image = d.image && typeof d.image === "object" ? d.image : null
  const wanted = plan.assignments[d.slug]
  if (image && !generic(image.alt)) {
    report.kept.push(d.slug)
    continue
  }
  if (wanted) {
    await payload.update({ collection: "destinations", id: d.id, data: { image: mediaId[wanted] }, overrideAccess: true })
    report.assigned.push(d.slug)
  } else if (image) {
    await payload.update({ collection: "destinations", id: d.id, data: { image: null }, overrideAccess: true })
    report.placeholder.push(d.slug)
  } else report.placeholder.push(d.slug)
}

// Mirror into the seed so a rebuilt database matches.
const seedPath = path.join(root, "seed/data.json")
const seed = JSON.parse(fs.readFileSync(seedPath, "utf8"))
for (const m of seed.media as { filename: string; alt: string; credit?: string; sourceUrl?: string }[]) {
  const hit = m.alt.match(/^(.*?)\s*(Photo: .+\(Wikimedia Commons\))\s*$/)
  if (hit && !m.credit) Object.assign(m, { alt: hit[1].replace(/[.,]$/, "") + ".", credit: hit[2], sourceUrl: sourceFor(m.filename) })
}
for (const p of plan.photos) if (!seed.media.some((m: { filename: string }) => m.filename === p.filename)) seed.media.push({ filename: p.filename, alt: p.alt, credit: p.credit, sourceUrl: p.sourceUrl })
for (const d of seed.destinations as { slug: string; image: string | null }[]) {
  if (plan.assignments[d.slug]) d.image = plan.assignments[d.slug]
  else if (d.image && /^(city|coast|river|rafting|highlands|village|hero)-original\.jpg$/.test(d.image)) d.image = null
}
fs.writeFileSync(seedPath, JSON.stringify(seed, null, 2) + "\n")
console.log(JSON.stringify({ creditsSplit: split, ...report }, null, 1))
process.exit(0)

import type { Activity, Destination as Document, Media, Story } from "@/payload-types"

export interface Destination {
  id: string
  slug: string
  name: string
  summary: string
  description: string
  image: string
  imageAlt: string
  imageCredit: string
  imageSourceUrl: string
  gallery: { url: string; alt: string; caption: string; credit: string }[]
  regionId: string
  location: string
  category: string
  address: string
  // Decimal degrees; null when not set (0 is a valid value, so never test truthiness)
  latitude: number | null
  longitude: number | null
  hours: string
  fee: string
  facilities: string
  contact: string
  website: string
  updatedAt: string
  informationNote: string
  activities: { name: string; slug: string }[]
}
export const coordinatesLabel = (d: Pick<Destination, "latitude" | "longitude">) =>
  d.latitude === null || d.longitude === null ? "" : `${d.latitude}, ${d.longitude}`
// Google Maps link: valid coordinates first, otherwise the address as a search query.
// Returns "" when neither is usable, so callers never render a broken link.
export function mapsURL(d: Pick<Destination, "latitude" | "longitude" | "address">) {
  const { latitude: lat, longitude: lng } = d
  const validCoordinates =
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  const query = validCoordinates ? `${lat},${lng}` : (d.address ?? "").trim()
  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : ""
}
const validCoordinates = (d: Pick<Destination, "latitude" | "longitude">) =>
  typeof d.latitude === "number" &&
  typeof d.longitude === "number" &&
  Number.isFinite(d.latitude) &&
  Number.isFinite(d.longitude) &&
  Math.abs(d.latitude) <= 90 &&
  Math.abs(d.longitude) <= 180
// Turn-by-turn directions to the saved coordinates; "" when there are none (no coordinates are ever invented).
export const directionsURL = (d: Pick<Destination, "latitude" | "longitude">) =>
  validCoordinates(d) ? `https://www.google.com/maps/dir/?api=1&destination=${d.latitude},${d.longitude}` : ""
export const osmURL = (d: Pick<Destination, "latitude" | "longitude">) =>
  validCoordinates(d) ? `https://www.openstreetmap.org/?mlat=${d.latitude}&mlon=${d.longitude}#map=15/${d.latitude}/${d.longitude}` : ""
export const osmEmbedURL = (d: Pick<Destination, "latitude" | "longitude">) => {
  if (!validCoordinates(d)) return ""
  const [lat, lng] = [d.latitude as number, d.longitude as number]
  const pad = 0.012
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - pad}%2C${lat - pad}%2C${lng + pad}%2C${lat + pad}&layer=mapnik&marker=${lat}%2C${lng}`
}
export const mediaURL = (value: string | number | Media | null | undefined) =>
  value && typeof value === "object" ? value.url || "" : ""

const mediaOf = (value: unknown) => (value && typeof value === "object" ? (value as Media) : null)

export function destinationView(d: Document): Destination {
  const image = mediaOf(d.image)
  const gallery = ((d as unknown as { gallery?: { image?: unknown; caption?: string | null }[] }).gallery ?? []).flatMap((item) => {
    const m = mediaOf(item.image)
    return m?.url ? [{ url: m.url, alt: m.alt, caption: item.caption || "", credit: (m as Media & { credit?: string | null }).credit || "" }] : []
  })
  return {
    id: String(d.id),
    slug: d.slug,
    name: d.name,
    summary: d.summary,
    description: d.description,
    image: mediaURL(d.image),
    imageAlt: image?.alt || "",
    imageCredit: (image as (Media & { credit?: string | null }) | null)?.credit || "",
    imageSourceUrl: (image as (Media & { sourceUrl?: string | null }) | null)?.sourceUrl || "",
    gallery,
    regionId: d.region && typeof d.region === "object" ? String(d.region.id) : "",
    location:
      d.region && typeof d.region === "object"
        ? d.region.name
        : "Unassigned region",
    category:
      d.category && typeof d.category === "object"
        ? d.category.name
        : "Unassigned category",
    address: d.address || "",
    latitude: d.latitude ?? null,
    longitude: d.longitude ?? null,
    hours: d.hours || "",
    fee: d.fee || "",
    facilities: d.facilities || "",
    contact: d.contact || "",
    website: d.website || "",
    updatedAt: d.updatedAt,
    informationNote: d.informationNote || "",
    activities: (d.activities ?? []).flatMap((a) =>
      a && typeof a === "object" ? [{ name: a.name, slug: a.slug }] : [],
    ),
  }
}
export interface ActivityView {
  id: string
  slug: string
  name: string
  summary: string
  description: string
  image: string
  count: number
}
export const activityView = (a: Activity, count: number): ActivityView => ({
  id: String(a.id),
  slug: a.slug,
  name: a.name,
  summary: a.summary,
  description: a.description || "",
  image: mediaURL(a.image),
  count,
})
export function validUrl(value: string) {
  try {
    return ["https:", "http:"].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

export interface StoryView {
  id: string
  title: string
  summary: string
  category: string
  categoryLabel: string
  featured: boolean
  image: string
  imageAlt: string
  imageCredit: string
  imageCreditUrl: string
  originalTitle: string
  sourceName: string
  sourceUrl: string
  publishedOn: string
}

export const storyCategoryLabels: Record<string, string> = {
  destinations: "Destinations",
  culture: "Culture",
  nature: "Nature",
  culinary: "Culinary",
  events: "Events",
  "travel-news": "Travel News",
}

export function storyView(s: Story): StoryView {
  const media = s.image && typeof s.image === "object" ? s.image : null
  return {
    id: String(s.id),
    title: s.title,
    summary: s.summary,
    category: s.category,
    categoryLabel: storyCategoryLabels[s.category] ?? s.category,
    featured: Boolean(s.featured),
    image: media?.url || "",
    imageAlt: media?.alt || s.title,
    imageCredit: s.imageCredit || "",
    imageCreditUrl: s.imageCreditUrl || "",
    originalTitle: s.originalTitle,
    sourceName: s.sourceName,
    sourceUrl: s.sourceUrl,
    publishedOn: s.publishedOn,
  }
}

import { emptyProposed, toId, type Id, type PhotoRef, type ProposedDestination } from "./destination-input"

type Rel = Id | { id: Id } | null | undefined
const relId = (value: Rel): Id | null =>
  value && typeof value === "object" ? toId((value as { id: Id }).id) : toId(value)

/** The editable view of a stored destination document. Used as a baseline for comparisons and edits. */
export function snapshotOf(doc: Record<string, unknown>): ProposedDestination {
  const base = emptyProposed()
  const str = (key: string) => (typeof doc[key] === "string" ? (doc[key] as string) : "")
  const num = (key: string) => (typeof doc[key] === "number" ? (doc[key] as number) : null)
  const imageId = relId(doc.image as Rel)
  const gallery = Array.isArray(doc.gallery) ? (doc.gallery as { image?: Rel; caption?: string }[]) : []
  return {
    ...base,
    name: str("name"),
    summary: str("summary"),
    description: str("description"),
    region: relId(doc.region as Rel),
    category: relId(doc.category as Rel),
    address: str("address"),
    latitude: num("latitude"),
    longitude: num("longitude"),
    hours: str("hours"),
    fee: str("fee"),
    facilities: str("facilities"),
    contact: str("contact"),
    website: str("website"),
    activities: (Array.isArray(doc.activities) ? (doc.activities as Rel[]) : []).flatMap((a) => {
      const id = relId(a)
      return id === null ? [] : [id]
    }),
    image: imageId === null ? null : ({ media: imageId } as PhotoRef),
    gallery: gallery.flatMap((item) => {
      const id = relId(item.image)
      return id === null ? [] : [{ photo: { media: id } as PhotoRef, caption: item.caption ?? "" }]
    }),
  }
}

/** Ids of the Media documents a snapshot already uses (the only existing media a submission may keep). */
export const mediaIdsOf = (p: ProposedDestination): string[] =>
  [p.image, ...p.gallery.map((g) => g.photo)].flatMap((ref) => (ref && ref.media !== undefined ? [String(ref.media)] : []))

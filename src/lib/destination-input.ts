// Shared, framework-free rules for destination content. Used by the destination admin form (browser),
// the submission service and the submissions collection hooks, so every layer enforces the same limits.

export type Id = number | string
export type PhotoRef = { media: Id; upload?: undefined } | { upload: Id; media?: undefined }
export interface GalleryItem {
  photo: PhotoRef
  caption: string
}
export interface ProposedDestination {
  name: string
  summary: string
  description: string
  region: Id | null
  category: Id | null
  address: string
  latitude: number | null
  longitude: number | null
  hours: string
  fee: string
  facilities: string
  contact: string
  website: string
  activities: Id[]
  image: PhotoRef | null
  gallery: GalleryItem[]
}

export const LIMITS = {
  name: 160,
  summary: 400,
  description: 20000,
  address: 1000,
  hours: 300,
  fee: 200,
  facilities: 2000,
  contact: 200,
  website: 500,
  caption: 200,
  gallery: 12,
} as const

export const FIELD_LABELS: Record<keyof ProposedDestination, string> = {
  name: "Destination name",
  summary: "Short description",
  description: "Full description",
  region: "Region / Kabupaten / Kota",
  category: "Category",
  address: "Full address",
  latitude: "Latitude",
  longitude: "Longitude",
  hours: "Opening hours",
  fee: "Entrance fee / ticket price",
  facilities: "Available facilities",
  contact: "Contact information",
  website: "Official website",
  activities: "Things to Do",
  image: "Main photograph",
  gallery: "Photo gallery",
}
export const FIELD_KEYS = Object.keys(FIELD_LABELS) as (keyof ProposedDestination)[]

export const emptyProposed = (): ProposedDestination => ({
  name: "",
  summary: "",
  description: "",
  region: null,
  category: null,
  address: "",
  latitude: null,
  longitude: null,
  hours: "",
  fee: "",
  facilities: "",
  contact: "",
  website: "",
  activities: [],
  image: null,
  gallery: [],
})

/** Payload ids are numeric in this project; accept numeric strings from forms and keep other ids as they are. */
export const toId = (value: unknown): Id | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim()) return /^\d+$/.test(value.trim()) ? Number(value.trim()) : value.trim()
  return null
}
const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : ""
const number = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null
  if (typeof value === "string" && !/^-?\d+(\.\d+)?$/.test(value.trim())) return Number.NaN
  const n = typeof value === "string" ? Number(value) : value
  return typeof n === "number" ? n : Number.NaN
}
const photoRef = (value: unknown): PhotoRef | null => {
  if (!value || typeof value !== "object") return null
  const { media, upload } = value as { media?: unknown; upload?: unknown }
  const m = toId(media)
  const u = toId(upload)
  if (m !== null && u === null) return { media: m }
  if (u !== null && m === null) return { upload: u }
  return null
}

/**
 * Reduce untrusted input to the allowlisted destination fields. Unknown keys are dropped, text is trimmed
 * and truncated, and coordinates that are not numbers become NaN (so validation can report them).
 */
export function sanitizeProposed(raw: unknown): ProposedDestination {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const seen = new Set<string>()
  const activities = (Array.isArray(r.activities) ? r.activities : []).flatMap((v) => {
    const id = toId(v)
    if (id === null || seen.has(String(id))) return []
    seen.add(String(id))
    return [id]
  })
  const gallery = (Array.isArray(r.gallery) ? r.gallery : []).slice(0, LIMITS.gallery).flatMap((item) => {
    const photo = photoRef((item as { photo?: unknown } | null)?.photo)
    return photo ? [{ photo, caption: text((item as { caption?: unknown }).caption, LIMITS.caption) }] : []
  })
  return {
    name: text(r.name, LIMITS.name),
    summary: text(r.summary, LIMITS.summary),
    description: text(r.description, LIMITS.description),
    region: toId(r.region),
    category: toId(r.category),
    address: text(r.address, LIMITS.address),
    latitude: number(r.latitude),
    longitude: number(r.longitude),
    hours: text(r.hours, LIMITS.hours),
    fee: text(r.fee, LIMITS.fee),
    facilities: text(r.facilities, LIMITS.facilities),
    contact: text(r.contact, LIMITS.contact),
    website: text(r.website, LIMITS.website),
    activities,
    image: photoRef(r.image),
    gallery,
  }
}

export function validWebsite(value: string) {
  try {
    return ["https:", "http:"].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

export type FieldErrors = Partial<Record<keyof ProposedDestination, string>>

/** Format rules that apply even to a draft: anything entered must be well formed. */
export function validateFormat(p: ProposedDestination): FieldErrors {
  const errors: FieldErrors = {}
  const { latitude: lat, longitude: lng } = p
  const latSet = lat !== null
  const lngSet = lng !== null
  if (latSet && (!Number.isFinite(lat) || lat < -90 || lat > 90))
    errors.latitude = "Latitude must be a decimal number between -90 and 90, for example -0.5333."
  if (lngSet && (!Number.isFinite(lng) || lng < -180 || lng > 180))
    errors.longitude = "Longitude must be a decimal number between -180 and 180, for example 101.4478."
  if (latSet && !lngSet) errors.longitude = "Enter the longitude too. Coordinates need both values."
  if (lngSet && !latSet) errors.latitude = "Enter the latitude too. Coordinates need both values."
  if (p.website && !validWebsite(p.website)) errors.website = "Use a valid website address starting with http:// or https://."
  return errors
}

/** Everything a reviewer needs before publication: format rules plus the required fields. */
export function validateForSubmit(p: ProposedDestination, type: "create" | "update"): FieldErrors {
  const errors = validateFormat(p)
  if (p.name.length < 3) errors.name = "Enter a destination name of at least 3 characters."
  if (!p.summary) errors.summary = "Enter a short description (up to 400 characters)."
  if (!p.description) errors.description = "Enter the full description."
  if (p.region === null) errors.region = "Select a region."
  if (p.category === null) errors.category = "Select a category."
  if (type === "create" && !p.image) errors.image = "Upload a main photograph before submitting a new destination."
  return errors
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const normalise = (key: keyof ProposedDestination, v: ProposedDestination[typeof key]) =>
  key === "activities" ? [...(v as Id[])].map(String).sort() : v

export type Change = { key: keyof ProposedDestination; label: string; before: unknown; after: unknown }
/** Fields whose value differs between two versions of a destination. */
export function diffProposed(before: ProposedDestination, after: ProposedDestination): Change[] {
  return FIELD_KEYS.flatMap((key) =>
    same(normalise(key, before[key]), normalise(key, after[key]))
      ? []
      : [{ key, label: FIELD_LABELS[key], before: before[key], after: after[key] }],
  )
}

export const slugify = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

export const SUBMISSION_TYPES = ["create", "update", "delete"] as const
export const SUBMISSION_STATUSES = ["draft", "pending", "approved", "rejected"] as const
export type SubmissionType = (typeof SUBMISSION_TYPES)[number]
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number]
export const STATUS_LABELS: Record<SubmissionStatus, string> = {
  draft: "Draft",
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
}
export const TYPE_LABELS: Record<SubmissionType, string> = {
  create: "Create",
  update: "Update",
  delete: "Delete",
}

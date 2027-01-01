import "server-only"
import type { Payload, Where } from "payload"
import { getPayloadClient } from "@/lib/payload"
import { sanitizeProposed, type Id, type PhotoRef, type ProposedDestination } from "@/lib/destination-input"
import { snapshotOf } from "@/lib/destination-snapshot"
import type { ManageUser } from "@/lib/app-auth"
import type { DestinationSubmission } from "@/payload-types"

const idOf = (value: unknown): Id | null =>
  value && typeof value === "object" ? ((value as { id: Id }).id ?? null) : ((value as Id | null | undefined) ?? null)

export interface Option {
  id: string
  name: string
}
export async function getFormOptions() {
  const payload = await getPayloadClient()
  const [regions, categories, activities] = await Promise.all(
    (["regions", "categories", "activities"] as const).map((collection) =>
      payload.find({ collection, pagination: false, depth: 0, sort: "name", overrideAccess: true, select: { name: true } as never }),
    ),
  )
  const map = (docs: { id: Id; name?: string }[]): Option[] => docs.map((d) => ({ id: String(d.id), name: d.name ?? "" }))
  return { regions: map(regions.docs as never), categories: map(categories.docs as never), activities: map(activities.docs as never) }
}

export interface PhotoView {
  key: string // "m:<id>" for published media, "u:<id>" for private uploads
  url: string
  alt: string
  credit: string
  pending: boolean
}
export const photoKey = (ref: PhotoRef) => (ref.media !== undefined ? `m:${ref.media}` : `u:${ref.upload}`)

/** Preview data for every photograph a proposal mentions. Uploads are read with the viewer's own access. */
export async function photoViews(payload: Payload, session: ManageUser, ...proposals: (ProposedDestination | null)[]) {
  const refs = proposals.flatMap((p) => (p ? [p.image, ...p.gallery.map((g) => g.photo)] : [])).filter((r): r is PhotoRef => Boolean(r))
  const media = [...new Set(refs.flatMap((r) => (r.media !== undefined ? [r.media] : [])))]
  const uploads = [...new Set(refs.flatMap((r) => (r.upload !== undefined ? [r.upload] : [])))]
  const views: Record<string, PhotoView> = {}
  if (media.length) {
    const found = await payload.find({ collection: "media", where: { id: { in: media as number[] } }, pagination: false, depth: 0, overrideAccess: true })
    for (const m of found.docs) views[`m:${m.id}`] = { key: `m:${m.id}`, url: m.url ?? "", alt: m.alt, credit: m.credit ?? "", pending: false }
  }
  if (uploads.length) {
    const found = await payload.find({ collection: "submission-photos", where: { id: { in: uploads as number[] } }, pagination: false, depth: 0, user: session.user, overrideAccess: false })
    for (const u of found.docs) views[`u:${u.id}`] = { key: `u:${u.id}`, url: `/manage/photo/${u.id}`, alt: u.alt, credit: u.credit ?? "", pending: !u.promotedMedia }
  }
  return views
}

export interface SubmissionRow {
  id: string
  destinationName: string
  type: DestinationSubmission["type"]
  status: DestinationSubmission["status"]
  submittedBy: string
  submittedById: string
  submittedAt: string | null
  updatedAt: string
  reviewNote: string
}
const rowOf = (s: DestinationSubmission): SubmissionRow => {
  const by = s.submittedBy && typeof s.submittedBy === "object" ? s.submittedBy : null
  return {
    id: String(s.id),
    destinationName: s.destinationName || "Untitled destination",
    type: s.type,
    status: s.status,
    submittedBy: by?.name || by?.email || "—",
    submittedById: String(idOf(s.submittedBy) ?? ""),
    submittedAt: s.submittedAt ?? null,
    updatedAt: s.updatedAt,
    reviewNote: s.reviewNote || "",
  }
}

export async function listSubmissions(session: ManageUser, filter: { status?: string; type?: string; page?: number } = {}) {
  const payload = await getPayloadClient()
  const where: Where = {}
  if (filter.status && ["draft", "pending", "approved", "rejected"].includes(filter.status)) where.status = { equals: filter.status }
  if (filter.type && ["create", "update", "delete"].includes(filter.type)) where.type = { equals: filter.type }
  const result = await payload.find({
    collection: "destination-submissions",
    where,
    sort: "-updatedAt",
    limit: 20,
    page: Math.max(1, filter.page ?? 1),
    depth: 1,
    user: session.user,
    overrideAccess: false,
  })
  return { rows: result.docs.map(rowOf), totalPages: result.totalPages, page: result.page ?? 1, total: result.totalDocs }
}

export async function getSubmission(session: ManageUser, id: Id) {
  const payload = await getPayloadClient()
  const submission = await payload.findByID({ collection: "destination-submissions", id: id as number, depth: 1, user: session.user, overrideAccess: false }).catch(() => null)
  if (!submission) return null
  const destinationId = idOf(submission.destination)
  const live = destinationId === null ? null : await payload.findByID({ collection: "destinations", id: destinationId as number, depth: 0, overrideAccess: true }).catch(() => null)
  const proposed = submission.proposed ? sanitizeProposed(submission.proposed) : null
  const base = submission.baseSnapshot ? sanitizeProposed(submission.baseSnapshot) : null
  const liveSnapshot = live ? snapshotOf(live as never) : null
  const photos = await photoViews(payload, session, proposed, base, liveSnapshot)
  const lookups = await getFormOptions()
  return { submission, row: rowOf(submission), proposed, base, live, liveSnapshot, photos, lookups }
}

// ---- dashboards ---------------------------------------------------------------------------------------

export type ActivityItem = { at: string; actor: string; action: string; destination: string; submissionId: string; note?: string | null }
async function recentActivity(payload: Payload, session: ManageUser, limit = 8): Promise<ActivityItem[]> {
  const result = await payload.find({ collection: "destination-submissions", sort: "-updatedAt", limit: 25, depth: 0, user: session.user, overrideAccess: false })
  return result.docs
    .flatMap((s) => (s.history ?? []).map((h) => ({ at: h.at, actor: h.actor, action: h.action, destination: s.destinationName || "Untitled destination", submissionId: String(s.id), note: h.note })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
}

export async function getMainDashboard(session: Extract<ManageUser, { role: "main" }>) {
  const payload = await getPayloadClient()
  const o = { user: session.user, overrideAccess: false } as const
  const count = (collection: "destination-submissions", where: Where) => payload.count({ collection, where, ...o }).then((r) => r.totalDocs)
  const [destinations, admins, pending, draftDestinations, openCreates, rejected, recent, activity] = await Promise.all([
    payload.count({ collection: "destinations", ...o }).then((r) => r.totalDocs),
    payload.count({ collection: "destination-admins", ...o }).then((r) => r.totalDocs),
    count("destination-submissions", { status: { equals: "pending" } }),
    count("destination-submissions", { and: [{ type: { equals: "create" } }, { status: { equals: "draft" } }] }),
    count("destination-submissions", { and: [{ type: { equals: "create" } }, { status: { in: ["draft", "pending"] } }] }),
    count("destination-submissions", { status: { equals: "rejected" } }),
    listSubmissions(session, {}),
    recentActivity(payload, session),
  ])
  const pendingRows = await listSubmissions(session, { status: "pending" })
  return { total: destinations + openCreates, destinations, admins, pending, draftDestinations, rejected, recent: recent.rows.slice(0, 6), pendingRows: pendingRows.rows.slice(0, 8), activity }
}

export async function getDestinationAdminDashboard(session: Extract<ManageUser, { role: "destination" }>) {
  const payload = await getPayloadClient()
  const o = { user: session.user, overrideAccess: false } as const
  const assigned = (session.user.assignedDestinations ?? []).map((d) => idOf(d)).filter((d): d is Id => d !== null)
  const [destinations, submissions, recent, activity] = await Promise.all([
    assigned.length
      ? payload.find({ collection: "destinations", where: { id: { in: assigned as number[] } }, pagination: false, depth: 1, sort: "name", overrideAccess: true })
      : Promise.resolve({ docs: [] as never[] }),
    payload.find({ collection: "destination-submissions", pagination: false, depth: 0, ...o }),
    listSubmissions(session, {}),
    recentActivity(payload, session),
  ])
  const byStatus = (s: string) => submissions.docs.filter((d) => d.status === s).length
  const openByDestination = new Map<string, DestinationSubmission>()
  for (const s of submissions.docs) {
    const dest = idOf(s.destination)
    if (dest !== null && (s.status === "draft" || s.status === "pending")) openByDestination.set(String(dest), s)
  }
  return {
    assigned: (destinations.docs as { id: Id; name: string; slug: string; image?: unknown; region?: unknown; category?: unknown; updatedAt: string }[]).map((d) => ({
      id: String(d.id),
      name: d.name,
      slug: d.slug,
      region: d.region && typeof d.region === "object" ? (d.region as { name: string }).name : "",
      category: d.category && typeof d.category === "object" ? (d.category as { name: string }).name : "",
      updatedAt: d.updatedAt,
      open: openByDestination.has(String(d.id))
        ? { id: String(openByDestination.get(String(d.id))!.id), status: openByDestination.get(String(d.id))!.status, type: openByDestination.get(String(d.id))!.type }
        : null,
    })),
    published: destinations.docs.length,
    pending: byStatus("pending"),
    rejected: byStatus("rejected"),
    drafts: byStatus("draft"),
    approved: byStatus("approved"),
    recent: recent.rows.slice(0, 6),
    activity,
  }
}

/** Counts for the Payload Admin dashboard widget (Main Administrator). */
export async function getAdminWidgetStats(payload: Payload, user: unknown) {
  const o = { user: user as never, overrideAccess: false } as const
  const subs = (where: Where) => payload.count({ collection: "destination-submissions", where, ...o }).then((r) => r.totalDocs)
  const [admins, pending, drafts, rejected] = await Promise.all([
    payload.count({ collection: "destination-admins", ...o }).then((r) => r.totalDocs),
    subs({ status: { equals: "pending" } }),
    subs({ and: [{ type: { equals: "create" } }, { status: { equals: "draft" } }] }),
    subs({ status: { equals: "rejected" } }),
  ])
  const recent = await payload.find({ collection: "destination-submissions", sort: "-updatedAt", limit: 25, depth: 0, ...o })
  const activity = recent.docs
    .flatMap((s) => (s.history ?? []).map((h) => ({ at: h.at, actor: h.actor, action: h.action, destination: s.destinationName || "Untitled destination", id: s.id })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6)
  return { admins, pending, drafts, rejected, recent: recent.docs.slice(0, 5), activity }
}

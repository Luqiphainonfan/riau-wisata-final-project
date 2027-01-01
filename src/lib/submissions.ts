import "server-only"
import fs from "node:fs/promises"
import path from "node:path"
import type { Payload } from "payload"
import { getPayloadClient } from "@/lib/payload"
import {
  diffProposed,
  sanitizeProposed,
  slugify,
  validateForSubmit,
  type FieldErrors,
  type Id,
  type PhotoRef,
  type ProposedDestination,
} from "@/lib/destination-input"
import { snapshotOf } from "@/lib/destination-snapshot"
import { checkReferences, fieldErrorsFromValidation } from "@/lib/submission-rules"
import type { Admin, DestinationAdmin, DestinationSubmission } from "@/payload-types"

type DestUser = DestinationAdmin & { collection: "destination-admins" }
type MainUser = Admin & { collection: "admins" }
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; fieldErrors?: FieldErrors }

// SQLite runs without transactions here, so a multi-step change (promote photos, write the destination, record the
// decision) is serialised per key inside this process and compensated when a later step fails. Without it a
// double click, or two reviewers, could publish the same submission twice (duplicate destination and photos).
const locks = new Map<string, Promise<unknown>>()
export async function withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(work)
  locks.set(key, run)
  try {
    return await run
  } finally {
    if (locks.get(key) === run) locks.delete(key)
  }
}

const asDest = { submissionService: true } as const
const asReview = { reviewService: true } as const
const idOf = (value: unknown): Id | null =>
  value && typeof value === "object" ? ((value as { id: Id }).id ?? null) : ((value as Id | null | undefined) ?? null)

function failure(error: unknown): { ok: false; error: string; fieldErrors?: FieldErrors } {
  const fieldErrors = fieldErrorsFromValidation(error) ?? undefined
  const first = (error as { data?: { errors?: { message?: string }[] } })?.data?.errors?.[0]?.message
  const message = error instanceof Error ? error.message : "Something went wrong."
  const known = (error as { isPublic?: boolean; status?: number } | null)
  // Payload wraps validation failures in a generic sentence; show the specific one.
  if (first) return { ok: false, error: first, fieldErrors }
  if (known?.isPublic || (known?.status && known.status < 500)) return { ok: false, error: message, fieldErrors }
  console.error("[submissions]", error)
  return { ok: false, error: "The change could not be saved. Try again, or contact the Main Administrator." }
}

// ---------------------------------------------------------------------------------------------------------
// Destination administrator operations. Each call runs with the administrator's own user and
// overrideAccess:false, so the collection access rules and the workflow hook apply to it.
// ---------------------------------------------------------------------------------------------------------

export type SaveInput = { proposed?: unknown; deleteReason?: string; submit?: boolean }

export function startSubmission(
  user: DestUser,
  input: { type: "create" | "update" | "delete"; destinationId?: Id | null; proposed?: unknown; deleteReason?: string; submit?: boolean },
): Promise<Result<{ id: Id }>> {
  // One open submission per destination; one open "create" per name and administrator.
  const key = input.type === "create" ? `create:${user.id}:${slugify(String((input.proposed as { name?: string } | undefined)?.name ?? ""))}` : `destination:${input.destinationId}`
  return withLock(key, () => startUnlocked(user, input))
}
async function startUnlocked(
  user: DestUser,
  input: { type: "create" | "update" | "delete"; destinationId?: Id | null; proposed?: unknown; deleteReason?: string; submit?: boolean },
): Promise<Result<{ id: Id }>> {
  const payload = await getPayloadClient()
  try {
    const doc = await payload.create({
      collection: "destination-submissions",
      data: {
        type: input.type,
        destination: input.type === "create" ? undefined : (input.destinationId as number | undefined),
        status: input.submit || input.type === "delete" ? "pending" : "draft",
        proposed: input.type === "delete" || input.proposed === undefined ? undefined : (sanitizeProposed(input.proposed) as never),
        deleteReason: input.deleteReason,
      },
      user,
      overrideAccess: false,
      context: asDest,
      depth: 0,
    })
    return { ok: true, id: doc.id }
  } catch (error) {
    return failure(error)
  }
}

export function saveSubmission(user: DestUser, id: Id, input: SaveInput): Promise<Result<{ id: Id; status: string }>> {
  return withLock(`submission:${id}`, () => saveSubmissionUnlocked(user, id, input))
}
async function saveSubmissionUnlocked(user: DestUser, id: Id, input: SaveInput): Promise<Result<{ id: Id; status: string }>> {
  const payload = await getPayloadClient()
  try {
    const doc = await payload.update({
      collection: "destination-submissions",
      id: id as number,
      data: {
        status: input.submit ? "pending" : "draft",
        proposed: input.proposed === undefined ? undefined : (sanitizeProposed(input.proposed) as never),
        deleteReason: input.deleteReason,
      },
      user,
      overrideAccess: false,
      context: asDest,
      depth: 0,
    })
    return { ok: true, id: doc.id, status: doc.status }
  } catch (error) {
    return failure(error)
  }
}

export function withdrawSubmission(user: DestUser, id: Id): Promise<Result> {
  return withLock(`submission:${id}`, () => withdrawSubmissionUnlocked(user, id))
}
async function withdrawSubmissionUnlocked(user: DestUser, id: Id): Promise<Result> {
  const payload = await getPayloadClient()
  try {
    await payload.update({ collection: "destination-submissions", id: id as number, data: { status: "draft" }, user, overrideAccess: false, context: asDest, depth: 0 })
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

export function discardSubmission(user: DestUser, id: Id): Promise<Result> {
  return withLock(`submission:${id}`, () => discardSubmissionUnlocked(user, id))
}
async function discardSubmissionUnlocked(user: DestUser, id: Id): Promise<Result> {
  const payload = await getPayloadClient()
  try {
    await payload.delete({ collection: "destination-submissions", id: id as number, user, overrideAccess: false, context: asDest, depth: 0 })
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

// ---------------------------------------------------------------------------------------------------------
// Main Administrator review
// ---------------------------------------------------------------------------------------------------------

async function readStoredFile(payload: Payload, collection: "submission-photos", doc: { filename?: string | null }) {
  const staticDir = (payload.collections[collection].config.upload as { staticDir?: string } | undefined)?.staticDir
  if (!staticDir || !doc.filename) throw new Error("The uploaded photograph could not be located.")
  return fs.readFile(path.join(/*turbopackIgnore: true*/ staticDir, path.basename(doc.filename)))
}

/** Copy a private submission photograph into the public Media library (once) and return the Media id. */
async function promotePhoto(payload: Payload, admin: MainUser, uploadId: Id): Promise<Id> {
  const photo = await payload.findByID({ collection: "submission-photos", id: uploadId as number, depth: 0, overrideAccess: true })
  const existing = idOf(photo.promotedMedia)
  if (existing !== null) return existing
  const data = await readStoredFile(payload, "submission-photos", photo)
  const media = await payload.create({
    collection: "media",
    data: { alt: photo.alt, credit: photo.credit || undefined },
    file: { data, mimetype: photo.mimeType || "image/jpeg", name: photo.filename || "photo.jpg", size: data.length },
    user: admin,
    overrideAccess: false,
    depth: 0,
  })
  await payload.update({
    collection: "submission-photos",
    id: photo.id,
    data: { promotedMedia: media.id },
    user: admin,
    overrideAccess: false,
    context: asReview,
    depth: 0,
  })
  return media.id
}

async function resolvePhoto(payload: Payload, admin: MainUser, ref: PhotoRef | null): Promise<Id | null> {
  if (!ref) return null
  return ref.media !== undefined ? ref.media : promotePhoto(payload, admin, ref.upload)
}

export type ReviewInput = { decision: "approve" | "reject"; note?: string; assignToSubmitter?: boolean }

export function reviewSubmission(admin: MainUser, id: Id, input: ReviewInput): Promise<Result<{ destinationId?: Id }>> {
  // The status is re-read inside the lock, so a repeated or concurrent approval sees "no longer pending".
  return withLock(`submission:${id}`, () => reviewUnlocked(admin, id, input))
}
async function reviewUnlocked(admin: MainUser, id: Id, input: ReviewInput): Promise<Result<{ destinationId?: Id }>> {
  const payload = await getPayloadClient()
  const submission = await payload.findByID({ collection: "destination-submissions", id: id as number, depth: 0, user: admin, overrideAccess: false }).catch(() => null)
  if (!submission) return { ok: false, error: "Submission not found." }
  if (submission.status !== "pending") return { ok: false, error: "This submission is no longer pending approval." }
  const review = (status: "approved" | "rejected", note: string, destination?: Id | null) =>
    payload.update({
      collection: "destination-submissions",
      id: submission.id,
      data: { status, reviewNote: note, destination: (destination ?? undefined) as number | undefined },
      user: admin,
      overrideAccess: false,
      context: asReview,
      depth: 0,
    })

  if (input.decision === "reject") {
    try {
      await review("rejected", input.note ?? "")
      return { ok: true }
    } catch (error) {
      return failure(error)
    }
  }

  const proposed = sanitizeProposed(submission.proposed)
  const base = submission.baseSnapshot ? sanitizeProposed(submission.baseSnapshot) : null
  const ownerId = idOf(submission.submittedBy)!
  const note = (input.note ?? "").trim()
  try {
    if (submission.type === "delete") {
      const destinationId = idOf(submission.destination)
      if (destinationId === null) return { ok: false, error: "The destination was already removed." }
      // Record the decision first: deleting is the step that can not be undone, so it goes last.
      await review("approved", note, destinationId)
      try {
        await payload.delete({ collection: "destinations", id: destinationId as number, user: admin, overrideAccess: false, depth: 0 })
      } catch (error) {
        await payload.db.updateOne({ collection: "destination-submissions", id: submission.id, data: { status: "pending", reviewNote: "" }, returning: false }).catch(() => undefined)
        throw error
      }
      // Other pending requests about a destination that no longer exists cannot be applied.
      const others = await payload.find({
        collection: "destination-submissions",
        where: { and: [{ status: { equals: "pending" } }, { id: { not_equals: submission.id } }, { destinationName: { equals: submission.destinationName ?? "" } }] },
        pagination: false,
        depth: 0,
        overrideAccess: true,
      })
      for (const other of others.docs)
        await payload.update({
          collection: "destination-submissions",
          id: other.id,
          data: { status: "rejected", reviewNote: "The destination was removed after an approved deletion request." },
          user: admin,
          overrideAccess: false,
          context: asReview,
          depth: 0,
        }).catch(() => undefined)
      return { ok: true }
    }

    const errors = {
      ...validateForSubmit(proposed, submission.type as "create" | "update"),
      ...(await checkReferences(payload, proposed, { type: submission.type as "create" | "update", base, ownerId })),
    }
    if (Object.keys(errors).length) return { ok: false, error: "The submission is incomplete: " + Object.values(errors)[0], fieldErrors: errors }

    if (submission.type === "create") {
      const slug = slugify(proposed.name)
      const clash = await payload.count({ collection: "destinations", where: { slug: { equals: slug } }, overrideAccess: true })
      if (clash.totalDocs) return { ok: false, error: `A published destination already uses the address /destinations/${slug}. Reject this submission and ask for a different name.` }
      const imageId = await resolvePhoto(payload, admin, proposed.image)
      const gallery = []
      for (const item of proposed.gallery) gallery.push({ image: (await resolvePhoto(payload, admin, item.photo)) as number, caption: item.caption || undefined })
      const created = await payload.create({
        collection: "destinations",
        data: {
          name: proposed.name,
          slug,
          summary: proposed.summary,
          description: proposed.description,
          region: proposed.region as number,
          category: proposed.category as number,
          address: proposed.address || undefined,
          latitude: proposed.latitude ?? undefined,
          longitude: proposed.longitude ?? undefined,
          hours: proposed.hours || undefined,
          fee: proposed.fee || undefined,
          facilities: proposed.facilities || undefined,
          contact: proposed.contact || undefined,
          website: proposed.website || undefined,
          activities: proposed.activities as number[],
          image: (imageId ?? undefined) as number | undefined,
          gallery,
        },
        user: admin,
        overrideAccess: false,
        depth: 0,
      })
      try {
        await review("approved", note, created.id)
      } catch (error) {
        // Keep the published site consistent with the submission: do not leave an orphan destination.
        await payload.delete({ collection: "destinations", id: created.id, user: admin, overrideAccess: false, depth: 0 }).catch(() => undefined)
        throw error
      }
      if (input.assignToSubmitter) await assignDestination(payload, admin, ownerId, created.id)
      return { ok: true, destinationId: created.id }
    }

    // update: apply only what the administrator changed, on top of the current published record.
    const destinationId = idOf(submission.destination)
    const live = destinationId === null ? null : await payload.findByID({ collection: "destinations", id: destinationId as number, depth: 0, overrideAccess: true }).catch(() => null)
    if (!live || destinationId === null) return { ok: false, error: "The destination no longer exists." }
    const changes = diffProposed(base ?? snapshotOf(live as never), proposed)
    const data: Record<string, unknown> = {}
    for (const change of changes) {
      if (change.key === "image") data.image = (await resolvePhoto(payload, admin, proposed.image)) ?? null
      else if (change.key === "gallery") {
        const rows = []
        for (const item of proposed.gallery) rows.push({ image: await resolvePhoto(payload, admin, item.photo), caption: item.caption || undefined })
        data.gallery = rows
      } else if (["address", "hours", "fee", "facilities", "contact", "website"].includes(change.key)) data[change.key] = (proposed[change.key] as string) || null
      else if (change.key === "latitude" || change.key === "longitude") data[change.key] = proposed[change.key]
      else data[change.key] = proposed[change.key]
    }
    const previous: Record<string, unknown> = {}
    for (const key of Object.keys(data)) {
      const value = (live as unknown as Record<string, unknown>)[key]
      previous[key] = key === "gallery" ? ((value as { image: unknown; caption?: string }[] | undefined) ?? []).map((r) => ({ image: idOf(r.image), caption: r.caption })) : (value ?? null)
    }
    await payload.update({ collection: "destinations", id: destinationId as number, data: data as never, user: admin, overrideAccess: false, depth: 0 })
    try {
      await review("approved", note, destinationId)
    } catch (error) {
      // Never leave the public record changed while the submission still shows as pending.
      await payload.update({ collection: "destinations", id: destinationId as number, data: previous as never, user: admin, overrideAccess: false, depth: 0 }).catch(() => undefined)
      throw error
    }
    return { ok: true, destinationId }
  } catch (error) {
    return failure(error)
  }
}

async function assignDestination(payload: Payload, admin: MainUser, destAdminId: Id, destinationId: Id) {
  const target = await payload.findByID({ collection: "destination-admins", id: destAdminId as number, depth: 0, overrideAccess: true }).catch(() => null)
  if (!target) return
  const current = ((target.assignedDestinations ?? []) as unknown[]).map((v) => idOf(v) as number)
  if (current.map(String).includes(String(destinationId))) return
  await payload.update({
    collection: "destination-admins",
    id: target.id,
    data: { assignedDestinations: [...current, destinationId as number] },
    user: admin,
    overrideAccess: false,
    depth: 0,
  })
}

export type { DestinationSubmission }

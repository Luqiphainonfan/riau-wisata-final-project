import { APIError, ValidationError } from "payload"
import type { CollectionBeforeChangeHook, CollectionConfig, Where } from "payload"
import { isActiveDestinationAdmin, isMainAdminUser, serviceCall, serviceOnlyField } from "../access/roles"
import { diffProposed, sanitizeProposed, SUBMISSION_STATUSES, SUBMISSION_TYPES, type ProposedDestination } from "../lib/destination-input"
import { snapshotOf } from "../lib/destination-snapshot"
import { checkReferences, fieldErrorsFor } from "../lib/submission-rules"

type Status = (typeof SUBMISSION_STATUSES)[number]
const OPEN: Status[] = ["draft", "pending"]
const forbidden = (message: string) => new APIError(message, 403, undefined, true)
const invalid = (message: string) => new APIError(message, 400, undefined, true)

// Allowed status changes made by the submitting destination administrator. Approval and rejection are
// reserved for the Main Administrator and can only happen through the review service.
const OWNER_TRANSITIONS: Record<Status, Status[]> = {
  draft: ["draft", "pending"],
  rejected: ["draft", "pending"],
  pending: ["draft"], // withdraw
  approved: [],
}

const asWhere = (w: Where): Where => w
const id = (value: unknown) => (value && typeof value === "object" ? (value as { id: unknown }).id : value)

/**
 * The single place that enforces the approval workflow on the server. Access functions decide who may reach
 * a document; this hook decides which changes are valid, whatever route they arrive by.
 */
const enforceWorkflow: CollectionBeforeChangeHook = async ({ data, originalDoc, operation, req }) => {
  const user = req.user
  if (!user) return data // trusted server-side maintenance without a user (CLI)
  const payload = req.payload
  const now = new Date().toISOString()
  const history = Array.isArray(originalDoc?.history) ? [...originalDoc.history] : []

  // ---- Main Administrator: review only ------------------------------------------------------------
  if (isMainAdminUser(user)) {
    const ctx = req.context as Record<string, unknown>
    if (!ctx.reviewService || operation !== "update" || !originalDoc) throw forbidden("Submissions are reviewed from the approval dashboard.")
    if (originalDoc.status !== "pending") throw invalid("Only a submission that is pending approval can be reviewed.")
    const status = data.status as Status
    if (status !== "approved" && status !== "rejected") throw invalid("A review must approve or reject the submission.")
    const note = typeof data.reviewNote === "string" ? data.reviewNote.trim() : ""
    if (status === "rejected" && note.length < 5)
      throw new ValidationError({ collection: "destination-submissions", errors: [{ label: "Rejection reason", path: "reviewNote", message: "Give a rejection reason of at least 5 characters so the administrator can act on it." }] }, req.t)
    // `data` already holds the stored document merged with the change; set only the review fields.
    data.status = status
    data.reviewNote = note
    if (originalDoc.type === "create" && status === "approved" && data.destination) data.destination = id(data.destination)
    else data.destination = id(originalDoc.destination) ?? undefined
    data.reviewedBy = user.id
    data.reviewedAt = now
    data.history = [...history, { at: now, actor: `${(user as { email?: string }).email ?? "Main Administrator"} (Main Administrator)`, action: status, note: note || undefined }]
    return data
  }

  // ---- Destination administrator ----------------------------------------------------------------------
  if (!isActiveDestinationAdmin(user)) throw forbidden("You are not allowed to change submissions.")
  if (!serviceCall(req)) throw forbidden("Submissions are changed from the destination administrator dashboard.")
  const owner = await payload.findByID({ collection: "destination-admins", id: user.id, depth: 0, overrideAccess: true, req })
  const assigned = new Set(((owner.assignedDestinations as unknown[]) ?? []).map((v) => String(id(v))))
  const actor = `${owner.name || owner.email} (Destination administrator)`
  const next = (data.status ?? originalDoc?.status ?? "draft") as Status
  if (!SUBMISSION_STATUSES.includes(next) || next === "approved" || (next === "rejected" && originalDoc?.status !== "rejected"))
    throw forbidden("Only the Main Administrator can approve or reject a submission.")

  let type = (originalDoc?.type ?? data.type) as (typeof SUBMISSION_TYPES)[number]
  let destinationId = id(originalDoc?.destination ?? data.destination)
  if (!SUBMISSION_TYPES.includes(type)) throw invalid("Choose a submission type.")

  if (operation === "create") {
    if (next !== "draft" && next !== "pending") throw invalid("A new submission starts as a draft or pending approval.")
    data.submittedBy = user.id
    if (type === "create") {
      destinationId = undefined
      data.destination = undefined
    } else {
      if (destinationId === undefined || destinationId === null || !assigned.has(String(destinationId)))
        throw forbidden("This destination is not assigned to you.")
    }
  } else {
    if (!originalDoc || String(id(originalDoc.submittedBy)) !== String(user.id)) throw forbidden("This submission belongs to another administrator.")
    // Identity fields never change after creation.
    for (const key of ["type", "destination", "submittedBy", "baseSnapshot", "baseUpdatedAt", "reviewedBy", "reviewedAt"] as const) delete (data as Record<string, unknown>)[key]
    if (!OWNER_TRANSITIONS[originalDoc.status as Status].includes(next))
      throw invalid(originalDoc.status === "pending" ? "This submission is waiting for review. Withdraw it before changing it." : "This submission can no longer be changed.")
    if (originalDoc.status === "pending" && (data.proposed !== undefined || data.deleteReason !== undefined))
      throw invalid("A pending submission cannot be edited. Withdraw it first.")
    delete (data as Record<string, unknown>).reviewNote
  }
  if (type !== "create") {
    if (!assigned.has(String(destinationId))) throw forbidden("This destination is no longer assigned to you.")
  }

  let live: Record<string, unknown> | null = null
  if (type !== "create") {
    live = (await payload.findByID({ collection: "destinations", id: destinationId as number | string, depth: 0, overrideAccess: true, req }).catch(() => null)) as Record<string, unknown> | null
    if (!live) throw invalid("This destination no longer exists.")
    data.destinationName = String(live.name ?? "")
  }

  if (operation === "create" && live) {
    data.baseSnapshot = snapshotOf(live)
    data.baseUpdatedAt = String(live.updatedAt ?? "")
    // Only one open submission per destination, so two people never edit the same record in parallel.
    const open = await payload.count({ collection: "destination-submissions", where: { and: [{ destination: { equals: destinationId as number | string } }, { status: { in: OPEN } }] }, overrideAccess: true, req })
    if (open.totalDocs) throw invalid("This destination already has an open submission. Finish or withdraw it first.")
  }

  if (type === "delete") {
    const reason = String((data.deleteReason ?? originalDoc?.deleteReason ?? "") || "").trim()
    data.deleteReason = reason
    if (next === "pending" && reason.length < 10)
      throw new ValidationError({ collection: "destination-submissions", errors: [{ label: "Reason", path: "deleteReason", message: "Explain why this destination should be removed (at least 10 characters)." }] }, req.t)
  } else {
    // Content: sanitise first, then validate. A draft only needs well-formed values; a submission is complete.
    const baseline = (operation === "create" ? (data.baseSnapshot as ProposedDestination | undefined) : (originalDoc?.baseSnapshot as ProposedDestination | undefined)) ?? null
    const raw = data.proposed ?? originalDoc?.proposed ?? baseline ?? {}
    let proposed = sanitizeProposed(raw)
    const submitting = next === "pending"
    if (type === "update" && submitting && live && operation === "update" && baseline && String(live.updatedAt) !== String(originalDoc?.baseUpdatedAt)) {
      // The published record changed since this draft began (another approval). Keep only what this
      // administrator changed and re-apply it on top of the current published data.
      const changed = diffProposed(baseline, proposed)
      const fresh = snapshotOf(live)
      for (const c of changed) (fresh as unknown as Record<string, unknown>)[c.key] = c.after
      proposed = fresh
      data.baseSnapshot = snapshotOf(live)
      data.baseUpdatedAt = String(live.updatedAt ?? "")
    }
    const errors = {
      ...fieldErrorsFor(proposed, type as "create" | "update", submitting),
      ...(await checkReferences(payload, proposed, { type: type as "create" | "update", base: (data.baseSnapshot as ProposedDestination | undefined) ?? baseline, ownerId: user.id, req })),
    }
    const entries = Object.entries(errors)
    if (entries.length)
      throw new ValidationError({ collection: "destination-submissions", errors: entries.map(([key, message]) => ({ label: key, path: `proposed.${key}`, message: String(message) })) }, req.t)
    data.proposed = proposed
    data.destinationName = type === "create" ? proposed.name || "Untitled destination" : data.destinationName
    if (operation === "create" && type === "create") {
      const same = await payload.count({ collection: "destination-submissions", where: { and: [{ submittedBy: { equals: user.id } }, { destinationName: { equals: data.destinationName } }, { type: { equals: "create" } }, { status: { in: OPEN } }] }, overrideAccess: true, req })
      if (same.totalDocs) throw invalid("You already have an open submission for a destination with this name. Continue that one instead.")
    }
    if (type === "update" && submitting && (data.baseSnapshot ?? baseline) && diffProposed((data.baseSnapshot ?? baseline) as ProposedDestination, proposed).length === 0)
      throw invalid("Nothing was changed. Edit at least one field before submitting.")
  }

  // ---- history -------------------------------------------------------------------------------------------
  const before = (originalDoc?.status ?? null) as Status | null
  let action: "created" | "saved" | "submitted" | "resubmitted" | "withdrawn" | "delete-requested" = "saved"
  if (next === "pending") {
    action = type === "delete" ? "delete-requested" : before === "rejected" ? "resubmitted" : "submitted"
    data.submittedAt = now
    data.reviewNote = ""
  } else if (before === "pending") action = "withdrawn"
  else if (operation === "create") action = "created"
  if (action !== "saved" || operation === "create")
    data.history = [...history, { at: now, actor, action, note: type === "delete" && next === "pending" ? String(data.deleteReason) : undefined }]
  data.status = next
  data.type = type
  return data
}

const system = { access: { create: serviceOnlyField, update: serviceOnlyField } } as const

export const DestinationSubmissions: CollectionConfig = {
  slug: "destination-submissions",
  labels: { singular: "Destination submission", plural: "Destination submissions" },
  admin: {
    useAsTitle: "destinationName",
    group: "Administration",
    defaultColumns: ["destinationName", "type", "status", "submittedBy", "submittedAt"],
    description:
      "Changes proposed by destination administrators. Review, compare and approve or reject them from the Approval dashboard at /manage/submissions. Documents here are read-only.",
  },
  defaultSort: "-updatedAt",
  access: {
    read: ({ req }) => {
      if (isMainAdminUser(req.user)) return true
      if (isActiveDestinationAdmin(req.user)) return { submittedBy: { equals: req.user!.id } }
      return false
    },
    create: ({ req }) => isActiveDestinationAdmin(req.user) && serviceCall(req),
    update: ({ req }) => {
      if (isMainAdminUser(req.user)) return serviceCall(req)
      if (isActiveDestinationAdmin(req.user) && serviceCall(req))
        return asWhere({ and: [{ submittedBy: { equals: req.user!.id } }, { status: { in: ["draft", "pending", "rejected"] } }] })
      return false
    },
    delete: ({ req }) => {
      if (isMainAdminUser(req.user)) return true
      if (isActiveDestinationAdmin(req.user) && serviceCall(req))
        return asWhere({ and: [{ submittedBy: { equals: req.user!.id } }, { status: { in: ["draft", "rejected"] } }] })
      return false
    },
  },
  hooks: { beforeChange: [enforceWorkflow] },
  fields: [
    { name: "destinationName", type: "text", index: true, ...system },
    {
      name: "type",
      type: "select",
      required: true,
      index: true,
      options: [
        { label: "Create new destination", value: "create" },
        { label: "Update existing destination", value: "update" },
        { label: "Delete destination", value: "delete" },
      ],
      ...system,
      admin: { position: "sidebar" },
    },
    {
      name: "status",
      type: "select",
      required: true,
      defaultValue: "draft",
      index: true,
      options: [
        { label: "Draft", value: "draft" },
        { label: "Pending approval", value: "pending" },
        { label: "Approved", value: "approved" },
        { label: "Rejected", value: "rejected" },
      ],
      ...system,
      admin: { position: "sidebar" },
    },
    { name: "destination", type: "relationship", relationTo: "destinations", index: true, ...system, admin: { position: "sidebar", description: "The published destination this submission changes. For new destinations it is filled in once approved." } },
    { name: "submittedBy", type: "relationship", relationTo: "destination-admins", index: true, ...system, admin: { position: "sidebar" } },
    { name: "submittedAt", type: "date", ...system, admin: { position: "sidebar", date: { pickerAppearance: "dayAndTime" } } },
    { name: "proposed", type: "json", ...system, admin: { components: { Field: "/components/JsonViewField#default" }, description: "The proposed destination content (read-only). Use Compare changes in the approval dashboard." } },
    { name: "baseSnapshot", type: "json", ...system, admin: { components: { Field: "/components/JsonViewField#default" }, description: "The published content this edit started from." } },
    { name: "baseUpdatedAt", type: "text", ...system, admin: { hidden: true } },
    { name: "deleteReason", type: "textarea", maxLength: 1000, ...system },
    { name: "reviewNote", label: "Reviewer feedback", type: "textarea", maxLength: 2000, ...system, admin: { description: "Shown to the destination administrator. Required when rejecting." } },
    { name: "reviewedBy", type: "relationship", relationTo: "admins", ...system, admin: { position: "sidebar" } },
    { name: "reviewedAt", type: "date", ...system, admin: { position: "sidebar", date: { pickerAppearance: "dayAndTime" } } },
    {
      name: "history",
      type: "array",
      ...system,
      admin: { description: "Audit trail of every step." },
      fields: [
        { name: "at", type: "date", required: true },
        { name: "actor", type: "text", required: true },
        {
          name: "action",
          type: "select",
          required: true,
          options: ["created", "saved", "submitted", "resubmitted", "withdrawn", "delete-requested", "approved", "rejected"],
        },
        { name: "note", type: "textarea" },
      ],
    },
  ],
}

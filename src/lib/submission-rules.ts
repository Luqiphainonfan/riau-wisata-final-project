import type { Payload, PayloadRequest } from "payload"
import { FIELD_KEYS, validateForSubmit, validateFormat, type FieldErrors, type ProposedDestination } from "./destination-input"
import { mediaIdsOf } from "./destination-snapshot"

/** Referential checks: every id a submission mentions must exist and be one the submitter may use. */
export async function checkReferences(
  payload: Payload,
  p: ProposedDestination,
  options: { type: "create" | "update"; base: ProposedDestination | null; ownerId: string | number; req?: PayloadRequest },
): Promise<FieldErrors> {
  const errors: FieldErrors = {}
  const find = (collection: "regions" | "categories" | "activities" | "submission-photos", ids: (string | number)[]) =>
    payload.count({ collection, where: { id: { in: ids } }, overrideAccess: true, req: options.req })
  if (p.region !== null && (await find("regions", [p.region])).totalDocs !== 1) errors.region = "Select an existing region."
  if (p.category !== null && (await find("categories", [p.category])).totalDocs !== 1) errors.category = "Select an existing category."
  if (p.activities.length && (await find("activities", p.activities)).totalDocs !== p.activities.length)
    errors.activities = "One of the selected Things to Do groups does not exist."

  const refs = [
    { key: "image" as const, ref: p.image },
    ...p.gallery.map((g) => ({ key: "gallery" as const, ref: g.photo })),
  ]
  const allowedMedia = new Set(options.base ? mediaIdsOf(options.base) : [])
  const uploadIds = refs.flatMap(({ ref }) => (ref && ref.upload !== undefined ? [ref.upload] : []))
  if (uploadIds.length) {
    const mine = await payload.count({
      collection: "submission-photos",
      where: { and: [{ id: { in: uploadIds } }, { owner: { equals: options.ownerId } }] },
      overrideAccess: true,
      req: options.req,
    })
    if (mine.totalDocs !== new Set(uploadIds.map(String)).size) {
      for (const { key, ref } of refs) if (ref && ref.upload !== undefined) errors[key] = "A selected photograph was not uploaded by you."
    }
  }
  for (const { key, ref } of refs)
    if (ref && ref.media !== undefined && !allowedMedia.has(String(ref.media)))
      errors[key] = "Only this destination's current photographs can be kept. Upload a new photograph instead."
  return errors
}

export function fieldErrorsFor(p: ProposedDestination, type: "create" | "update", submit: boolean): FieldErrors {
  return submit ? validateForSubmit(p, type) : validateFormat(p)
}

/** Convert Payload ValidationError paths such as `proposed.latitude` into form field errors. */
export function fieldErrorsFromValidation(error: unknown): FieldErrors | null {
  const list = (error as { data?: { errors?: { path?: string; message?: string }[] } } | null)?.data?.errors
  if (!Array.isArray(list)) return null
  const result: FieldErrors = {}
  for (const item of list) {
    const key = item.path?.replace(/^proposed\./, "") as keyof ProposedDestination
    if (FIELD_KEYS.includes(key) && item.message) result[key] = item.message
  }
  return Object.keys(result).length ? result : null
}

import type { CollectionSlug, PayloadRequest, Validate } from "payload"
import { relationship, upload } from "payload/shared"

const toIds = (value: unknown): unknown[] =>
  (Array.isArray(value) ? value : value == null || value === "" ? [] : [value]).map((v) =>
    v && typeof v === "object" ? ((v as { id?: unknown; value?: unknown }).value ?? (v as { id?: unknown }).id) : v,
  )

/**
 * Payload's default relationship validation does not check that the target
 * exists, so a bad id reaches the database and surfaces as an HTTP 500. Run the
 * default checks, then confirm every referenced document exists.
 */
export const mustExist =
  (collection: CollectionSlug, label: string, kind: "relationship" | "upload" = "relationship"): Validate =>
  async (value, options) => {
    const base = await (kind === "upload" ? upload : relationship)(value as never, options as never)
    if (base !== true) return base
    const ids = toIds(value)
    if (!ids.length) return true
    const req = (options as { req?: PayloadRequest }).req
    if (!req) return true
    try {
      const found = await req.payload.count({
        collection,
        where: { id: { in: ids as (string | number)[] } },
        req,
        overrideAccess: true,
      })
      return found.totalDocs >= new Set(ids.map(String)).size || `Select an existing ${label}.`
    } catch {
      return `Select an existing ${label}.`
    }
  }

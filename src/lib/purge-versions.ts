import type { CollectionSlug, PayloadRequest, Where } from "payload"

/**
 * Payload keeps a version history per document. A required relationship (a destination's region, category or
 * gallery image; a story's image) is NOT NULL in those history tables, so deleting the target of an old snapshot
 * fails with a database error (HTTP 500). Callers run this only after their own "still in use" check has passed:
 * the snapshots that mention the deleted item are then dropped, so a genuinely unused item can be deleted.
 */
export async function purgeVersionsReferencing(req: PayloadRequest, collection: CollectionSlug, where: Where) {
  await req.payload.db.deleteVersions({ collection, where, req } as never)
}

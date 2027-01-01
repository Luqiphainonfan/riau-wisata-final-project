import type { Access, FieldAccess, PayloadRequest } from "payload"

/** The Main Administrator: the existing `admins` collection (Payload Admin users). */
export const isMainAdminUser = (user: unknown): boolean =>
  Boolean(user && (user as { collection?: string }).collection === "admins")

/** A destination administrator whose account is active. Suspended accounts lose every permission at once. */
export const isActiveDestinationAdmin = (user: unknown): user is { id: number | string; collection: "destination-admins"; status?: string } =>
  Boolean(
    user &&
      (user as { collection?: string }).collection === "destination-admins" &&
      (user as { status?: string }).status === "active",
  )

export const mainAdminOnly: Access = ({ req }) => isMainAdminUser(req.user)

/**
 * Submission writes are made only by the server-side submission service, which sets one of these flags on the
 * Local API call. A REST or GraphQL request can never set `req.context`, so it can not pass this check.
 */
export const serviceCall = (req: PayloadRequest) =>
  Boolean((req.context as Record<string, unknown> | undefined)?.submissionService || (req.context as Record<string, unknown> | undefined)?.reviewService)
export const serviceOnlyField: FieldAccess = ({ req }) => serviceCall(req)
export const mainAdminField: FieldAccess = ({ req }) => isMainAdminUser(req.user)

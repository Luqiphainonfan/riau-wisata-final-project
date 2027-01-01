import "server-only"
import { cookies, headers } from "next/headers"
import { createPayloadRequest, logoutOperation, type Payload } from "payload"
import { getPayloadClient } from "@/lib/payload"
import { isActiveDestinationAdmin, isMainAdminUser } from "@/access/roles"
import type { Admin, DestinationAdmin } from "@/payload-types"

/**
 * Sessions for the management area (/manage).
 *
 * - Main Administrator: the existing Payload Admin session (the `payload-token` cookie). Nothing new is
 *   issued; /manage simply recognises a signed-in `admins` user.
 * - Destination administrator: a separate `dest-session` cookie holding a Payload JWT for the
 *   `destination-admins` collection. Keeping it apart from `payload-token` means signing in or out here never
 *   touches the CMS session, and a destination administrator can never be mistaken for a CMS user.
 */
export const DEST_COOKIE = "dest-session"
export const DEST_SESSION_SECONDS = 2 * 60 * 60

export type ManageUser =
  | { role: "main"; user: Admin & { collection: "admins" } }
  | { role: "destination"; user: DestinationAdmin & { collection: "destination-admins" } }

export const destCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.ADMIN_COOKIE_SECURE === "true",
  path: "/",
  maxAge: DEST_SESSION_SECONDS,
}

async function destinationUser(payload: Payload, token: string | undefined) {
  if (!token) return null
  // Only this token is authenticated: ambient cookies (such as the CMS token) are never forwarded.
  const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${token}` }) })
  return isActiveDestinationAdmin(user) ? (user as unknown as Extract<ManageUser, { role: "destination" }>["user"]) : null
}

export async function getManageUser(): Promise<ManageUser | null> {
  const payload = await getPayloadClient()
  const jar = await cookies()
  const { user } = await payload.auth({ headers: await headers() })
  if (isMainAdminUser(user)) return { role: "main", user: user as Extract<ManageUser, { role: "main" }>["user"] }
  const dest = await destinationUser(payload, jar.get(DEST_COOKIE)?.value)
  return dest ? { role: "destination", user: dest } : null
}

export async function signOutDestination() {
  const payload = await getPayloadClient()
  const jar = await cookies()
  const token = jar.get(DEST_COOKIE)?.value
  if (token) {
    try {
      const { user } = await payload.auth({ headers: new Headers({ Authorization: `JWT ${token}` }) })
      if (user && user.collection === "destination-admins") {
        const req = await createPayloadRequest({ payload, user })
        await logoutOperation({ collection: payload.collections["destination-admins"], req })
      }
    } catch {
      // Already expired: the cookie is cleared below either way.
    }
  }
  jar.delete(DEST_COOKIE)
}

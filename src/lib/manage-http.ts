import "server-only"
import { getManageUser, type ManageUser } from "@/lib/app-auth"

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } })

const hostOf = (value: string | null | undefined) => {
  try {
    return value ? new URL(value.includes("://") ? value : `http://${value}`).host : null
  } catch {
    return null
  }
}

/**
 * Cookies are SameSite=Lax, which already blocks cross-site POSTs. This adds a second, explicit check: when the
 * browser sends an Origin header it must belong to this site (or the platform preview host).
 */
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin) return true
  const originHost = hostOf(origin)
  const allowed = new Set(
    [
      request.headers.get("host"),
      request.headers.get("x-forwarded-host")?.split(",")[0]?.trim(),
      hostOf(process.env.FIGMA_PUBLIC_URL),
      hostOf(process.env.NEXT_PUBLIC_SITE_URL),
    ].filter(Boolean),
  )
  return Boolean(originHost && allowed.has(originHost))
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return null
  try {
    const body = await request.json()
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

type Guard<R extends ManageUser["role"]> = { ok: true; session: Extract<ManageUser, { role: R }> } | { ok: false; response: Response }

/** Server-side gate for every management endpoint: same-origin, signed in, and the right role. */
export async function guard<R extends ManageUser["role"]>(request: Request, role: R): Promise<Guard<R>> {
  if (!sameOrigin(request)) return { ok: false, response: json({ error: "Cross-site request blocked." }, 403) }
  const session = await getManageUser()
  if (!session) return { ok: false, response: json({ error: "Sign in to continue." }, 401) }
  if (session.role !== role) return { ok: false, response: json({ error: "You are not allowed to do this." }, 403) }
  return { ok: true, session: session as Extract<ManageUser, { role: R }> }
}

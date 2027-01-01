import { cookies } from "next/headers"
import { getPayloadClient } from "@/lib/payload"
import { DEST_COOKIE, destCookieOptions } from "@/lib/app-auth"
import { json, readJson, sameOrigin } from "@/lib/manage-http"

// Destination administrator sign-in. There is deliberately no registration endpoint: accounts are created by
// the Main Administrator in the CMS.
export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Cross-site request blocked." }, 403)
  const body = await readJson(request)
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
  const password = typeof body?.password === "string" ? body.password : ""
  if (!email || !password) return json({ error: "Enter your email address and password." }, 400)
  const payload = await getPayloadClient()
  try {
    const { token, user } = await payload.login({ collection: "destination-admins", data: { email, password } })
    if (!token) return json({ error: "Sign-in failed." }, 401)
    ;(await cookies()).set(DEST_COOKIE, token, destCookieOptions)
    return json({ ok: true, name: (user as { name?: string }).name ?? email })
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    // Say why only when it helps the person (locked or suspended); never reveal whether an account exists.
    if (/locked/i.test(message)) return json({ error: "Too many failed attempts. Wait 10 minutes and try again." }, 429)
    if (/not active/i.test(message)) return json({ error: "This account is not active. Contact the Main Administrator." }, 403)
    return json({ error: "Invalid email address or password." }, 401)
  }
}

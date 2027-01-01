import { signOutDestination } from "@/lib/app-auth"
import { json, sameOrigin } from "@/lib/manage-http"

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Cross-site request blocked." }, 403)
  await signOutDestination()
  return json({ ok: true })
}

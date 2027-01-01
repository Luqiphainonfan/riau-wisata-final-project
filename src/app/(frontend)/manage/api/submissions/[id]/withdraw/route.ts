import { guard, json } from "@/lib/manage-http"
import { toId } from "@/lib/destination-input"
import { withdrawSubmission } from "@/lib/submissions"

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await guard(request, "destination")
  if (!gate.ok) return gate.response
  const id = toId((await params).id)
  if (id === null) return json({ error: "Invalid request." }, 400)
  const result = await withdrawSubmission(gate.session.user, id)
  return json(result, result.ok ? 200 : 422)
}

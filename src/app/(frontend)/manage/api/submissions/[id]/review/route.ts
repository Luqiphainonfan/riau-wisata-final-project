import { guard, json, readJson } from "@/lib/manage-http"
import { toId } from "@/lib/destination-input"
import { reviewSubmission } from "@/lib/submissions"

// Only a signed-in Main Administrator can reach the review service. A destination administrator receives 403.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await guard(request, "main")
  if (!gate.ok) return gate.response
  const id = toId((await params).id)
  const body = await readJson(request)
  const decision = body?.decision === "approve" || body?.decision === "reject" ? body.decision : null
  if (id === null || !decision) return json({ error: "Invalid request." }, 400)
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : ""
  if (decision === "reject" && note.length < 5) return json({ ok: false, error: "Give a rejection reason of at least 5 characters so the administrator can act on it." }, 422)
  const result = await reviewSubmission(gate.session.user, id, { decision, note, assignToSubmitter: body?.assignToSubmitter === true })
  return json(result, result.ok ? 200 : 422)
}

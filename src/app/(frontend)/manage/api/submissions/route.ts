import { guard, json, readJson } from "@/lib/manage-http"
import { toId } from "@/lib/destination-input"
import { startSubmission } from "@/lib/submissions"

const TYPES = ["create", "update", "delete"] as const

export async function POST(request: Request) {
  const gate = await guard(request, "destination")
  if (!gate.ok) return gate.response
  const body = await readJson(request)
  const type = TYPES.find((t) => t === body?.type)
  if (!body || !type) return json({ error: "Choose a submission type." }, 400)
  const result = await startSubmission(gate.session.user, {
    type,
    destinationId: toId(body.destinationId),
    proposed: body.proposed,
    deleteReason: typeof body.deleteReason === "string" ? body.deleteReason.slice(0, 1000) : undefined,
    submit: body.submit === true,
  })
  return json(result, result.ok ? 201 : 422)
}

import { guard, json, readJson } from "@/lib/manage-http"
import { toId } from "@/lib/destination-input"
import { discardSubmission, saveSubmission } from "@/lib/submissions"

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: Request, { params }: Ctx) {
  const gate = await guard(request, "destination")
  if (!gate.ok) return gate.response
  const id = toId((await params).id)
  const body = await readJson(request)
  if (id === null || !body) return json({ error: "Invalid request." }, 400)
  const result = await saveSubmission(gate.session.user, id, {
    proposed: body.proposed,
    deleteReason: typeof body.deleteReason === "string" ? body.deleteReason.slice(0, 1000) : undefined,
    submit: body.submit === true,
  })
  return json(result, result.ok ? 200 : 422)
}

export async function DELETE(request: Request, { params }: Ctx) {
  const gate = await guard(request, "destination")
  if (!gate.ok) return gate.response
  const id = toId((await params).id)
  if (id === null) return json({ error: "Invalid request." }, 400)
  const result = await discardSubmission(gate.session.user, id)
  return json(result, result.ok ? 200 : 422)
}

import fs from "node:fs/promises"
import path from "node:path"
import { getManageUser } from "@/lib/app-auth"
import { getPayloadClient } from "@/lib/payload"
import { toId } from "@/lib/destination-input"

// Streams a private submission photograph to its owner or the Main Administrator. Access is enforced by the
// collection's read rule, so another administrator's photograph answers 404.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getManageUser()
  const id = toId((await params).id)
  if (!session || id === null) return new Response("Not found", { status: 404 })
  const payload = await getPayloadClient()
  const photo = await payload.findByID({ collection: "submission-photos", id: id as number, depth: 0, user: session.user, overrideAccess: false }).catch(() => null)
  const staticDir = (payload.collections["submission-photos"].config.upload as { staticDir?: string } | undefined)?.staticDir
  if (!photo?.filename || !staticDir) return new Response("Not found", { status: 404 })
  try {
    const bytes = await fs.readFile(path.join(/*turbopackIgnore: true*/ staticDir, path.basename(photo.filename)))
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": photo.mimeType || "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    })
  } catch {
    return new Response("Not found", { status: 404 })
  }
}

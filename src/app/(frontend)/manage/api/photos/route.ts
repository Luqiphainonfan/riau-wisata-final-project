import { getPayloadClient } from "@/lib/payload"
import { guard, json } from "@/lib/manage-http"
import { MAX_IMAGE_BYTES } from "@/lib/validate-image"

// Photograph upload for destination administrators. Files go to the private submission-photos collection,
// which runs the same image validation as the public Media library.
export async function POST(request: Request) {
  const gate = await guard(request, "destination")
  if (!gate.ok) return gate.response
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return json({ error: "Upload a JPEG, PNG or WebP image." }, 400)
  }
  const file = form.get("file")
  const alt = String(form.get("alt") ?? "").trim()
  const credit = String(form.get("credit") ?? "").trim()
  if (!(file instanceof File) || !file.size) return json({ error: "Choose a photograph to upload." }, 400)
  if (file.size > MAX_IMAGE_BYTES) return json({ error: "Upload a valid JPEG, PNG or WebP image no larger than 5 MB." }, 400)
  if (alt.length < 5) return json({ error: "Describe the photograph in at least 5 characters (alt text)." }, 422)
  if (form.get("rights") !== "true") return json({ error: "Confirm that you have the right to share this photograph." }, 422)
  const payload = await getPayloadClient()
  try {
    const data = Buffer.from(await file.arrayBuffer())
    const doc = await payload.create({
      collection: "submission-photos",
      data: { alt: alt.slice(0, 300), credit: credit.slice(0, 300) || undefined, rightsConfirmed: true },
      file: { data, mimetype: file.type, name: file.name, size: data.length },
      user: gate.session.user,
      overrideAccess: false,
      depth: 0,
    })
    return json({ ok: true, id: doc.id, url: `/manage/photo/${doc.id}`, alt: doc.alt, credit: doc.credit ?? "" }, 201)
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed."
    return json({ ok: false, error: message }, 422)
  }
}

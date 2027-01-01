"use client"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import {
  LIMITS,
  sanitizeProposed,
  validateForSubmit,
  validateFormat,
  type FieldErrors,
  type PhotoRef,
  type ProposedDestination,
} from "@/lib/destination-input"
import type { Option, PhotoView } from "@/lib/manage-data"
import { ConfirmDialog } from "./ui"

type Values = {
  name: string
  summary: string
  description: string
  region: string
  category: string
  address: string
  latitude: string
  longitude: string
  hours: string
  fee: string
  facilities: string
  contact: string
  website: string
  activities: string[]
  image: PhotoRef | null
  gallery: { photo: PhotoRef; caption: string }[]
}

export interface SubmissionFormProps {
  mode: "create" | "update"
  submissionId: string | null
  destinationId: string | null
  destinationName: string
  initial: ProposedDestination
  photos: Record<string, PhotoView>
  options: { regions: Option[]; categories: Option[]; activities: Option[] }
  rejectedNote: string
}

const toValues = (p: ProposedDestination): Values => ({
  name: p.name,
  summary: p.summary,
  description: p.description,
  region: p.region === null ? "" : String(p.region),
  category: p.category === null ? "" : String(p.category),
  address: p.address,
  latitude: p.latitude === null ? "" : String(p.latitude),
  longitude: p.longitude === null ? "" : String(p.longitude),
  hours: p.hours,
  fee: p.fee,
  facilities: p.facilities,
  contact: p.contact,
  website: p.website,
  activities: p.activities.map(String),
  image: p.image,
  gallery: p.gallery,
})
const refKey = (r: PhotoRef) => (r.media !== undefined ? `m:${r.media}` : `u:${r.upload}`)

function Field({ id, label, hint, error, wide, children }: { id: string; label: string; hint?: string; error?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`form-field ${wide ? "wide" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error && (
        <small id={`${id}-hint`} className="mt-1.5 block text-[12px] leading-snug text-[#67706b]">
          {hint}
        </small>
      )}
      {error && (
        <span id={`${id}-error`} className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

function Section({ number, title, intro, children }: { number: number; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 mb-12 min-w-0 border-0 border-t border-[#d7d8cf] p-0 pt-8">
      <legend className="float-left mb-6 w-full p-0">
        <span className="eyebrow !mb-2">Step {number}</span>
        <span className="block text-[26px] font-medium tracking-tight text-[#17211d]">{title}</span>
        {intro && <span className="mt-1 block max-w-xl text-[13px] leading-relaxed text-[#67706b]">{intro}</span>}
      </legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  )
}

function Thumb({ view, size = "md" }: { view: PhotoView; size?: "md" | "sm" }) {
  const dims = size === "md" ? "h-32 w-48" : "h-20 w-28"
  return (
    <div className={`relative shrink-0 overflow-hidden bg-[#e4e5db] ${dims}`}>
      <Image src={view.url} alt={view.alt} fill sizes="200px" className="object-cover" />
    </div>
  )
}

export default function SubmissionForm(props: SubmissionFormProps) {
  const router = useRouter()
  const uid = useId()
  const [values, setValues] = useState<Values>(() => toValues(props.initial))
  const [photos, setPhotos] = useState(props.photos)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [busy, setBusy] = useState<"save" | "submit" | "discard" | null>(null)
  const [dialog, setDialog] = useState<"submit" | "discard" | null>(null)
  const [dirty, setDirty] = useState(false)
  const [uploadFor, setUploadFor] = useState<"main" | "gallery" | null>(null)
  const submissionId = useRef(props.submissionId)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setDirty(true)
    setNotice(null)
    setErrors((e) => ({ ...e, [key]: undefined }))
  }
  const proposed = useMemo(() => sanitizeProposed(values), [values])
  const fid = (name: string) => `${uid}-${name}`
  const aria = (name: keyof FieldErrors) => ({
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `${fid(name)}-error` : `${fid(name)}-hint`,
  })

  function focusFirst(found: FieldErrors) {
    const first = Object.keys(found)[0]
    if (!first) return
    requestAnimationFrame(() => (formRef.current?.querySelector(`[id$="-${first}"]`) as HTMLElement | null)?.focus())
  }

  async function send(submit: boolean) {
    const local = submit ? validateForSubmit(proposed, props.mode) : validateFormat(proposed)
    if (Object.keys(local).length) {
      setErrors(local)
      setNotice({ kind: "error", text: submit ? "Complete the highlighted fields before submitting for approval." : "Fix the highlighted fields to save." })
      focusFirst(local)
      return
    }
    setBusy(submit ? "submit" : "save")
    setNotice(null)
    try {
      const creating = !submissionId.current
      const response = await fetch(creating ? "/manage/api/submissions" : `/manage/api/submissions/${submissionId.current}`, {
        method: creating ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(creating ? { type: props.mode, destinationId: props.destinationId, proposed, submit } : { proposed, submit }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) {
        const fieldErrors = (body.fieldErrors ?? {}) as FieldErrors
        setErrors(fieldErrors)
        setNotice({ kind: "error", text: body.error || "The change could not be saved." })
        focusFirst(fieldErrors)
        return
      }
      setDirty(false)
      submissionId.current = String(body.id)
      setDialog(null)
      if (submit) router.replace(`/manage/submissions/${body.id}?submitted=1`)
      else if (creating) router.replace(`/manage/submissions/${body.id}?saved=1`)
      else {
        setNotice({ kind: "ok", text: "Draft saved. Nothing is published until the Main Administrator approves it." })
        router.refresh()
      }
    } catch {
      setNotice({ kind: "error", text: "The server could not be reached. Your changes are still on this page; try again." })
    } finally {
      setBusy(null)
      setDialog(null)
    }
  }

  async function discard() {
    if (!submissionId.current) return router.push("/manage")
    setBusy("discard")
    try {
      const response = await fetch(`/manage/api/submissions/${submissionId.current}`, { method: "DELETE" })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) {
        setNotice({ kind: "error", text: body.error || "The draft could not be discarded." })
        return
      }
      setDirty(false)
      router.push("/manage/submissions")
      router.refresh()
    } finally {
      setBusy(null)
      setDialog(null)
    }
  }

  const text = (name: "name" | "address" | "hours" | "fee" | "contact" | "website", extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input id={fid(name)} value={values[name]} maxLength={LIMITS[name]} onChange={(e) => set(name, e.target.value)} {...aria(name)} {...extra} />
  )
  const area = (name: "summary" | "description" | "address" | "facilities", rows: number) => (
    <textarea id={fid(name)} rows={rows} value={values[name]} maxLength={LIMITS[name]} onChange={(e) => set(name, e.target.value)} {...aria(name)} />
  )
  const count = (name: "summary" | "description" | "address" | "facilities") => `${values[name].length} / ${LIMITS[name].toLocaleString()} characters`

  const mainView = values.image ? photos[refKey(values.image)] : null

  return (
    <form
      ref={formRef}
      className="destination-form !max-w-[920px]"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        setDialog("submit")
      }}
    >
      {props.rejectedNote && (
        <div className="notice error" role="alert">
          <strong>Returned by the Main Administrator.</strong>
          <br />
          {props.rejectedNote}
        </div>
      )}
      <div aria-live="polite">
        {notice && (
          <div className={`notice ${notice.kind === "error" ? "error" : ""}`} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.text}
          </div>
        )}
      </div>

      <Section number={1} title="Basic information" intro="What the destination is called and how it is described to visitors.">
        <div className="form-grid">
          <Field id={fid("name")} label="Destination name *" error={errors.name} hint="At least 3 characters." wide>
            {text("name")}
          </Field>
          <Field id={fid("summary")} label="Short description *" error={errors.summary} hint={`One or two sentences for cards and search. ${count("summary")}`} wide>
            {area("summary", 3)}
          </Field>
          <Field id={fid("description")} label="Full description *" error={errors.description} hint={`Separate paragraphs with a blank line. ${count("description")}`} wide>
            {area("description", 9)}
          </Field>
          <Field id={fid("category")} label="Category *" error={errors.category}>
            <select id={fid("category")} value={values.category} onChange={(e) => set("category", e.target.value)} {...aria("category")}>
              <option value="">Select a category</option>
              {props.options.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Section>

      <Section number={2} title="Location details" intro="Where visitors can find it. Leave coordinates empty when you do not know them: nothing is guessed.">
        <div className="form-grid">
          <Field id={fid("region")} label="Region / Kabupaten / Kota *" error={errors.region} wide>
            <select id={fid("region")} value={values.region} onChange={(e) => set("region", e.target.value)} {...aria("region")}>
              <option value="">Select a region</option>
              {props.options.regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id={fid("address")} label="Full address" error={errors.address} hint={`Street, village / district, city, province. ${count("address")}`} wide>
            {area("address", 3)}
          </Field>
          <Field id={fid("latitude")} label="Latitude" error={errors.latitude} hint="Decimal degrees from -90 to 90, e.g. -0.5333. Southern latitudes are negative.">
            <input id={fid("latitude")} inputMode="decimal" placeholder="-0.5333" value={values.latitude} onChange={(e) => set("latitude", e.target.value)} {...aria("latitude")} />
          </Field>
          <Field id={fid("longitude")} label="Longitude" error={errors.longitude} hint="Decimal degrees from -180 to 180, e.g. 101.4478. Enter both coordinates or neither.">
            <input id={fid("longitude")} inputMode="decimal" placeholder="101.4478" value={values.longitude} onChange={(e) => set("longitude", e.target.value)} {...aria("longitude")} />
          </Field>
        </div>
      </Section>

      <Section number={3} title="Visitor information" intro="Practical details. An empty field is shown to visitors as “Information not available”.">
        <div className="form-grid">
          <Field id={fid("hours")} label="Opening hours" error={errors.hours} hint="For example: Daily 08:00–17:00.">
            {text("hours")}
          </Field>
          <Field id={fid("fee")} label="Entrance fee / ticket price" error={errors.fee} hint="For example: Free, or Rp 10.000 adults.">
            {text("fee")}
          </Field>
          <Field id={fid("facilities")} label="Available facilities" error={errors.facilities} hint={`One per line: parking, toilets, prayer room… ${count("facilities")}`} wide>
            {area("facilities", 4)}
          </Field>
        </div>
      </Section>

      <Section number={4} title="Contact & website">
        <div className="form-grid">
          <Field id={fid("contact")} label="Contact information" error={errors.contact} hint="Phone number, e-mail address or the office to ask.">
            {text("contact")}
          </Field>
          <Field id={fid("website")} label="Official website" error={errors.website} hint="A full address starting with http:// or https://.">
            {text("website", { type: "url", inputMode: "url", placeholder: "https://" })}
          </Field>
        </div>
      </Section>

      <Section number={5} title="Photography" intro="Use photographs that really show this destination, taken by you or shared with permission. JPEG, PNG or WebP, up to 5 MB.">
        {errors.image && (
          <span className="field-error mb-4" role="alert">
            {errors.image}
          </span>
        )}
        <div className="flex flex-wrap items-start gap-5">
          {mainView ? <Thumb view={mainView} /> : <div className="grid h-32 w-48 place-items-center bg-[#e4e5db] px-3 text-center text-[12px] text-[#67706b]">No main photograph yet</div>}
          <div className="min-w-[200px] flex-1 text-[13px] text-[#67706b]">
            <strong className="block text-[#17211d]">Main photograph</strong>
            {mainView ? (
              <>
                <span className="block">{mainView.alt}</span>
                {mainView.credit && <span className="block text-[12px]">{mainView.credit}</span>}
                {mainView.pending && <span className="mt-1 block text-[12px] font-semibold text-[#6b4a05]">Uploaded for review. Visitors see it only after approval.</span>}
              </>
            ) : (
              <span className="block">Required for a new destination.</span>
            )}
            <div className="mt-3 flex flex-wrap gap-4">
              <button type="button" className="quiet-button !p-0" onClick={() => setUploadFor(uploadFor === "main" ? null : "main")}>
                {mainView ? "Replace photograph" : "Upload photograph"}
              </button>
              {mainView && props.mode === "update" && (
                <button type="button" className="quiet-button !p-0 danger" onClick={() => set("image", null)}>
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
        {uploadFor === "main" && (
          <PhotoUpload
            onCancel={() => setUploadFor(null)}
            onDone={(view) => {
              setPhotos((p) => ({ ...p, [view.key]: view }))
              set("image", { upload: view.key.slice(2) })
              setUploadFor(null)
            }}
          />
        )}

        <h3 className="mb-3 mt-9 text-[15px] font-bold">Photo gallery (optional, up to {LIMITS.gallery})</h3>
        {values.gallery.length === 0 && <p className="!m-0 text-[13px]">No additional photographs.</p>}
        <ul className="m-0 grid list-none gap-4 p-0">
          {values.gallery.map((item, index) => {
            const view = photos[refKey(item.photo)]
            return (
              <li key={`${refKey(item.photo)}-${index}`} className="flex flex-wrap items-center gap-4 border-t border-[#d7d8cf] pt-4">
                {view && <Thumb view={view} size="sm" />}
                <div className="min-w-[180px] flex-1">
                  <label htmlFor={fid(`caption-${index}`)}>Caption for {view?.alt ? `“${view.alt.slice(0, 40)}”` : "photograph"}</label>
                  <input
                    id={fid(`caption-${index}`)}
                    value={item.caption}
                    maxLength={LIMITS.caption}
                    onChange={(e) => set("gallery", values.gallery.map((g, i) => (i === index ? { ...g, caption: e.target.value } : g)))}
                  />
                </div>
                <button type="button" className="quiet-button danger" onClick={() => set("gallery", values.gallery.filter((_, i) => i !== index))}>
                  Remove
                </button>
              </li>
            )
          })}
        </ul>
        {errors.gallery && (
          <span className="field-error" role="alert">
            {errors.gallery}
          </span>
        )}
        {values.gallery.length < LIMITS.gallery && (
          <button type="button" className="quiet-button mt-3 !px-0" onClick={() => setUploadFor(uploadFor === "gallery" ? null : "gallery")}>
            + Add a gallery photograph
          </button>
        )}
        {uploadFor === "gallery" && (
          <PhotoUpload
            onCancel={() => setUploadFor(null)}
            onDone={(view) => {
              setPhotos((p) => ({ ...p, [view.key]: view }))
              set("gallery", [...values.gallery, { photo: { upload: view.key.slice(2) }, caption: "" }])
              setUploadFor(null)
            }}
          />
        )}
      </Section>

      <Section number={6} title="Things to Do" intro="Traveller-interest groups this destination belongs to. Choose all that fit.">
        {errors.activities && (
          <span className="field-error mb-3" role="alert">
            {errors.activities}
          </span>
        )}
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {props.options.activities.map((a) => {
            const checked = values.activities.includes(a.id)
            return (
              <label key={a.id} className="flex cursor-pointer items-center gap-3 py-2 !text-[14px] !font-normal">
                <input
                  type="checkbox"
                  className="!m-0 !h-4 !w-4 !p-0 accent-[var(--accent)]"
                  checked={checked}
                  onChange={() => set("activities", checked ? values.activities.filter((v) => v !== a.id) : [...values.activities, a.id])}
                />
                {a.name}
              </label>
            )
          })}
        </div>
      </Section>

      <div className="form-actions !mt-2 flex-wrap items-center border-t border-[#d7d8cf] pt-8">
        <button type="submit" className="button primary" disabled={busy !== null}>
          {busy === "submit" ? "Submitting…" : props.mode === "create" ? "Submit for approval" : "Submit changes for approval"} <span aria-hidden="true">→</span>
        </button>
        <button type="button" className="button dark" onClick={() => send(false)} disabled={busy !== null}>
          {busy === "save" ? "Saving…" : "Save draft"}
        </button>
        {submissionId.current && (
          <button type="button" className="quiet-button danger" onClick={() => setDialog("discard")} disabled={busy !== null}>
            Discard draft
          </button>
        )}
      </div>
      <p className="!mt-4 text-[12px]">Saving a draft does not publish anything. Submitted changes stay private until the Main Administrator approves them.</p>

      <ConfirmDialog
        open={dialog === "submit"}
        title="Submit for approval?"
        confirmLabel="Submit"
        busy={busy === "submit"}
        onConfirm={() => send(true)}
        onCancel={() => setDialog(null)}
      >
        The Main Administrator will review {props.mode === "create" ? "this new destination" : `your changes to ${props.destinationName}`}. You cannot edit it while it is waiting, but you can withdraw it.
      </ConfirmDialog>
      <ConfirmDialog open={dialog === "discard"} title="Discard this draft?" confirmLabel="Discard draft" danger busy={busy === "discard"} onConfirm={discard} onCancel={() => setDialog(null)}>
        The draft and its changes will be deleted. Uploaded photographs stay in your private library. Published content is not affected.
      </ConfirmDialog>
    </form>
  )
}

function PhotoUpload({ onDone, onCancel }: { onDone: (view: PhotoView) => void; onCancel: () => void }) {
  const id = useId()
  const [file, setFile] = useState<File | null>(null)
  const [alt, setAlt] = useState("")
  const [credit, setCredit] = useState("")
  const [rights, setRights] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  // This panel sits inside the destination form, and nested <form> elements are invalid HTML, so it uploads
  // from a button handler rather than its own submit event.
  async function upload() {
    if (!file?.size) return setError("Choose a photograph to upload.")
    if (file.size > 5 * 1024 * 1024) return setError("The photograph is larger than 5 MB.")
    if (alt.trim().length < 5) return setError("Describe the photograph in at least 5 characters (alt text).")
    if (!rights) return setError("Confirm that you have the right to share this photograph.")
    const data = new FormData()
    data.set("file", file)
    data.set("alt", alt.trim())
    data.set("credit", credit.trim())
    data.set("rights", "true")
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/manage/api/photos", { method: "POST", body: data })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) return setError(body.error || "The upload failed.")
      onDone({ key: `u:${body.id}`, url: body.url, alt: body.alt, credit: body.credit, pending: true })
    } catch {
      setError("The upload could not be completed. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-5 border border-[#d7d8cf] bg-[#f8f7f2] p-5" role="group" aria-label="Upload a photograph">
      <div className="form-grid">
        <div className="form-field wide">
          <label htmlFor={`${id}-file`}>Photograph (JPEG, PNG or WebP, up to 5 MB)</label>
          <input id={`${id}-file`} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <div className="form-field wide">
          <label htmlFor={`${id}-alt`}>Describe the photograph (alt text) *</label>
          <input id={`${id}-alt`} value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={300} placeholder="e.g. The yellow palace seen from the river bank" />
        </div>
        <div className="form-field wide">
          <label htmlFor={`${id}-credit`}>Photographer and licence</label>
          <input id={`${id}-credit`} value={credit} onChange={(e) => setCredit(e.target.value)} maxLength={300} placeholder="Photo: Your name, shared with permission" />
        </div>
        <label className="form-field wide flex items-start gap-3 !text-[13px] !font-normal">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="!m-0 !mt-1 !h-4 !w-4 !p-0 accent-[var(--accent)]" />
          <span>I took this photograph or have permission to publish it on this website.</span>
        </label>
      </div>
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
      <div className="mt-4 flex items-center gap-5">
        <button type="button" className="button dark" disabled={busy} onClick={upload}>
          {busy ? "Uploading…" : "Upload photograph"}
        </button>
        <button type="button" className="quiet-button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}

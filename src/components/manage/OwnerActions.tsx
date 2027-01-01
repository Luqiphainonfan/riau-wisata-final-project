"use client"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "./ui"

/** Withdraw a pending submission (back to draft). */
export function WithdrawButton({ id }: { id: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function withdraw() {
    setBusy(true)
    try {
      const response = await fetch(`/manage/api/submissions/${id}/withdraw`, { method: "POST" })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) return setError(body.error || "The submission could not be withdrawn.")
      setOpen(false)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className="button dark" onClick={() => setOpen(true)}>
        Withdraw submission
      </button>
      {error && <span className="field-error" role="alert">{error}</span>}
      <ConfirmDialog open={open} title="Withdraw this submission?" confirmLabel="Withdraw" busy={busy} onConfirm={withdraw} onCancel={() => setOpen(false)}>
        It returns to your drafts so you can edit it. The Main Administrator will no longer see it in the approval queue.
      </ConfirmDialog>
    </>
  )
}

/** Request deletion of a published destination: the Main Administrator decides. */
export function DeleteRequestButton({ destinationId, destinationName }: { destinationId: string; destinationName: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function request() {
    if (reason.trim().length < 10) return setError("Explain why this destination should be removed (at least 10 characters).")
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/manage/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "delete", destinationId, deleteReason: reason }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) return setError(body.error || "The request could not be sent.")
      setOpen(false)
      router.push(`/manage/submissions/${body.id}?submitted=1`)
      router.refresh()
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className="quiet-button danger" onClick={() => { setOpen(true); setError("") }}>
        Request deletion
      </button>
      <ConfirmDialog open={open} title={`Request deletion of ${destinationName}?`} confirmLabel="Send request" danger busy={busy} onConfirm={request} onCancel={() => setOpen(false)}>
        <p className="!mt-0 !mb-3">You cannot delete a published destination yourself. The Main Administrator will review this request; the destination stays online until they approve it.</p>
        <label htmlFor="delete-reason" className="!text-[12px]">Reason *</label>
        <textarea id="delete-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => { setReason(e.target.value); setError("") }} aria-invalid={error ? true : undefined} />
        {error && <span className="field-error" role="alert">{error}</span>}
      </ConfirmDialog>
    </>
  )
}

/** A withdrawn deletion request: send it again, or drop it. */
export function DeleteDraftActions({ id }: { id: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState<"send" | "drop" | null>(null)
  const [error, setError] = useState("")
  async function run(kind: "send" | "drop") {
    setBusy(kind)
    setError("")
    try {
      const response = await fetch(`/manage/api/submissions/${id}`, kind === "send" ? { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ submit: true }) } : { method: "DELETE" })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) return setError(body.error || "That did not work.")
      if (kind === "drop") router.push("/manage/submissions")
      router.refresh()
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="mt-6 flex flex-wrap items-center gap-5">
      <button type="button" className="button dark" disabled={busy !== null} onClick={() => run("send")}>{busy === "send" ? "Sending…" : "Send request again"}</button>
      <button type="button" className="quiet-button danger" disabled={busy !== null} onClick={() => run("drop")}>Discard request</button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  )
}

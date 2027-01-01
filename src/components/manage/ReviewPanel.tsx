"use client"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "./ui"

export default function ReviewPanel({ id, type, submitterName, destinationName }: { id: string; type: "create" | "update" | "delete"; submitterName: string; destinationName: string }) {
  const router = useRouter()
  const [dialog, setDialog] = useState<"approve" | "reject" | null>(null)
  const [note, setNote] = useState("")
  const [assign, setAssign] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function decide(decision: "approve" | "reject") {
    if (decision === "reject" && note.trim().length < 5) {
      setError("Give a rejection reason of at least 5 characters so the administrator can act on it.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const response = await fetch(`/manage/api/submissions/${id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note, assignToSubmitter: type === "create" && assign }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) {
        setError(body.error || "The decision could not be saved.")
        setDialog(null)
        return
      }
      setDialog(null)
      router.replace(`/manage/submissions/${id}?reviewed=${decision}`)
      router.refresh()
    } catch {
      setError("The server could not be reached. Nothing was changed; try again.")
      setDialog(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="review-title" className="mt-14 border-t-2 border-[#17211d] bg-[#eeece4] p-6 sm:p-8">
      <h2 id="review-title" className="!mt-0">Your decision</h2>
      <p className="!mt-0 text-[13px]">
        {type === "delete"
          ? `Approving permanently deletes ${destinationName} from the public website.`
          : type === "create"
            ? "Approving publishes this destination in the public catalog straight away."
            : "Approving replaces the published information with the proposed changes."}{" "}
        Rejecting leaves the public website unchanged and sends your reason to {submitterName}.
      </p>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      <label htmlFor="review-note" className="mt-5">
        Note to the administrator <span className="font-normal text-[#67706b]">(required when rejecting)</span>
      </label>
      <textarea id="review-note" rows={4} maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setError("") }} aria-invalid={error && note.trim().length < 5 ? true : undefined} />
      {type === "create" && (
        <label className="flex items-center gap-3 !text-[13px] !font-normal">
          <input type="checkbox" className="!m-0 !h-4 !w-4 !p-0 accent-[var(--accent)]" checked={assign} onChange={(e) => setAssign(e.target.checked)} />
          Also assign the new destination to {submitterName} so they can keep it up to date.
        </label>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-5">
        <button type="button" className="button primary" disabled={busy} onClick={() => setDialog("approve")}>
          Approve <span aria-hidden="true">✓</span>
        </button>
        <button
          type="button"
          className="button !border !border-[#a33224] !bg-white !text-[#a33224]"
          disabled={busy}
          onClick={() => (note.trim().length < 5 ? setError("Write a rejection reason of at least 5 characters first, so the administrator can act on it.") : setDialog("reject"))}
        >
          Reject
        </button>
      </div>
      <ConfirmDialog open={dialog === "approve"} title={type === "delete" ? "Delete this destination?" : "Approve this submission?"} confirmLabel={type === "delete" ? "Approve and delete" : "Approve"} danger={type === "delete"} busy={busy} onConfirm={() => decide("approve")} onCancel={() => setDialog(null)}>
        {type === "delete" ? `${destinationName} and its page will be removed from the public website. This cannot be undone.` : "The public website will show this information immediately."}
      </ConfirmDialog>
      <ConfirmDialog open={dialog === "reject"} title="Reject this submission?" confirmLabel="Reject" danger busy={busy} onConfirm={() => decide("reject")} onCancel={() => setDialog(null)}>
        {submitterName} will see this reason and can revise and resubmit: “{note.trim()}”
      </ConfirmDialog>
    </section>
  )
}

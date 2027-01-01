"use client"
import { useEffect, useRef, type ReactNode } from "react"
import { STATUS_LABELS, TYPE_LABELS, type SubmissionStatus, type SubmissionType } from "@/lib/destination-input"

const statusStyle: Record<SubmissionStatus, string> = {
  draft: "bg-[#e4e5db] text-[#3d4641]",
  pending: "bg-[#f6e6bd] text-[#6b4a05]",
  approved: "bg-[#dcebe3] text-[#1f5a3e]",
  rejected: "bg-[#f8e5df] text-[#863524]",
}
export function StatusBadge({ status }: { status: SubmissionStatus }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-1 text-[11px] font-bold tracking-wide ${statusStyle[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  )
}
export function TypeBadge({ type }: { type: SubmissionType }) {
  return <span className="inline-flex items-center border border-[#d7d8cf] px-2.5 py-1 text-[11px] font-bold tracking-wide text-[#3d4641]">{TYPE_LABELS[type]}</span>
}

/** Modal confirmation built on the native <dialog>, so focus handling and Escape work without extra code. */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean
  title: string
  confirmLabel: string
  danger?: boolean
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
  children?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])
  return (
    <dialog ref={ref} className="delete-confirm" onClose={onCancel} onCancel={onCancel} aria-labelledby="confirm-title">
      <div>
        <h2 id="confirm-title" className="!m-0 !text-[26px]">
          {title}
        </h2>
        <div className="my-4 text-[14px] leading-relaxed text-[#67706b]">{children}</div>
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className={`button ${danger ? "!bg-[#a33224] !text-white" : "dark"}`} onClick={onConfirm} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
          <button type="button" className="quiet-button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </dialog>
  )
}

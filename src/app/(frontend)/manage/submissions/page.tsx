import Link from "next/link"
import { redirect } from "next/navigation"
import { getManageUser } from "@/lib/app-auth"
import { listSubmissions } from "@/lib/manage-data"
import { ManageHeader, SubmissionTable } from "@/components/manage/server"

const statuses = [
  ["", "All"],
  ["pending", "Pending approval"],
  ["draft", "Draft"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
] as const
const types = [
  ["", "All types"],
  ["create", "Create"],
  ["update", "Update"],
  ["delete", "Delete"],
] as const

export default async function SubmissionsPage({ searchParams }: { searchParams: Promise<{ status?: string; type?: string; page?: string }> }) {
  const session = await getManageUser()
  if (!session) redirect("/manage/login")
  const { status = "", type = "", page = "1" } = await searchParams
  const list = await listSubmissions(session, { status, type, page: Number(page) || 1 })
  const href = (next: { status?: string; type?: string; page?: number }) => {
    const q = new URLSearchParams()
    const s = next.status ?? status
    const t = next.type ?? type
    if (s) q.set("status", s)
    if (t) q.set("type", t)
    if (next.page && next.page > 1) q.set("page", String(next.page))
    return `/manage/submissions${q.size ? `?${q}` : ""}`
  }
  return (
    <>
      <ManageHeader session={session} current="submissions" title={session.role === "main" ? "Approvals" : "My submissions"}>
        {session.role === "destination" && (
          <Link className="button primary" href="/manage/submissions/new">
            Add new destination <span aria-hidden="true">+</span>
          </Link>
        )}
      </ManageHeader>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#d7d8cf] pb-4">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
          {statuses.map(([value, label]) => (
            <Link key={value} href={href({ status: value, page: 1 })} aria-current={status === value ? "page" : undefined} className={status === value ? "border-b-2 border-[var(--accent)] pb-1 font-bold" : "pb-1 text-[#67706b]"}>
              {label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Filter by type" className="flex flex-wrap gap-x-5 text-[12px]">
          {types.map(([value, label]) => (
            <Link key={value} href={href({ type: value, page: 1 })} aria-current={type === value ? "page" : undefined} className={type === value ? "font-bold underline underline-offset-4" : "text-[#67706b]"}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
      <p className="results-meta !pb-2">
        {list.total} submission{list.total === 1 ? "" : "s"}
      </p>
      <SubmissionTable
        rows={list.rows}
        role={session.role}
        empty={session.role === "main" ? "No submissions match this filter." : "You have no submissions here yet. Propose changes from My destinations, or add a new destination."}
      />
      {list.totalPages > 1 && (
        <nav className="mt-8 flex items-center justify-between text-[13px]" aria-label="Pagination">
          {list.page > 1 ? <Link href={href({ page: list.page - 1 })}>← Previous</Link> : <span />}
          <span className="text-[#67706b]">Page {list.page} of {list.totalPages}</span>
          {list.page < list.totalPages ? <Link href={href({ page: list.page + 1 })}>Next →</Link> : <span />}
        </nav>
      )}
    </>
  )
}

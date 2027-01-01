import Link from "next/link"
import type { ManageUser } from "@/lib/app-auth"
import type { ActivityItem, SubmissionRow } from "@/lib/manage-data"
import type { SubmissionStatus, SubmissionType } from "@/lib/destination-input"
import SignOutButton from "./SignOutButton"
import { StatusBadge, TypeBadge } from "./ui"

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })
export const formatDate = (value?: string | null) => {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? dateFormat.format(date) : "—"
}

const mainLinks = [
  { href: "/manage", label: "Dashboard" },
  { href: "/manage/submissions?status=pending", label: "Approvals", key: "submissions" },
  { href: "/admin/collections/destinations", label: "Destinations" },
  { href: "/admin/collections/destination-admins", label: "Administrators" },
  { href: "/admin/collections/activities", label: "Things to Do" },
  { href: "/admin/collections/stories", label: "Stories" },
  { href: "/admin/globals/home", label: "Homepage" },
  { href: "/admin/collections/media", label: "Media" },
]
const destinationLinks = [
  { href: "/manage", label: "Dashboard" },
  { href: "/manage/destinations", label: "My destinations", key: "destinations" },
  { href: "/manage/submissions", label: "Submissions", key: "submissions" },
  { href: "/manage/submissions/new", label: "Add new destination", key: "new" },
]

export function ManageHeader({ session, current, title, children }: { session: ManageUser; current?: string; title: string; children?: React.ReactNode }) {
  const links = session.role === "main" ? mainLinks : destinationLinks
  const name = session.role === "main" ? session.user.email : session.user.name || session.user.email
  return (
    <>
      <div className="admin-topline">
        <span className="eyebrow">{session.role === "main" ? "Main Administrator" : "Destination administrator"}</span>
        <span className="flex items-center gap-4 text-[12px] text-[#67706b]">
          <span className="max-w-[40vw] truncate">{name}</span>
          <SignOutButton role={session.role} />
        </span>
      </div>
      <nav className="admin-nav" aria-label="Management">
        {links.map((l) => (
          <a key={l.href} href={l.href} aria-current={current && (l.key === current || (!l.key && current === "dashboard" && l.href === "/manage")) ? "page" : undefined}>
            {l.label}
          </a>
        ))}
      </nav>
      <div className="admin-heading">
        <h1>{title}</h1>
        {children}
      </div>
    </>
  )
}

export function Stat({ label, value, note, href }: { label: string; value: number | string; note?: string; href?: string }) {
  return (
    <div className={href ? "relative transition-colors hover:!bg-[#e6e3d8]" : undefined}>
      <strong>{value}</strong>
      {href ? (
        <Link href={href} className="block !text-[12px] !text-[#67706b] after:absolute after:inset-0">
          {label}
        </Link>
      ) : (
        <span>{label}</span>
      )}
      {note && <small className="mt-1 block text-[11px] text-[#858b87]">{note}</small>}
    </div>
  )
}

export function SubmissionTable({ rows, role, empty }: { rows: SubmissionRow[]; role: ManageUser["role"]; empty: string }) {
  if (!rows.length)
    return (
      <div className="empty-state !py-14" role="status">
        <p className="!m-0">{empty}</p>
      </div>
    )
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
        <caption className="sr-only">Submissions</caption>
        <thead>
          <tr className="border-b border-[#17211d] text-[11px] uppercase tracking-[.12em] text-[#67706b]">
            {["ID", "Destination", role === "main" ? "Submitted by" : "Feedback", "Date", "Type", "Status", "Actions"].map((h) => (
              <th key={h} scope="col" className="py-3 pr-4 font-bold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-[#d7d8cf] align-top">
              <td className="py-4 pr-4 font-mono text-[12px] text-[#67706b]">#{r.id}</td>
              <th scope="row" className="max-w-[260px] py-4 pr-4 font-semibold"><Link href={`/manage/submissions/${r.id}`} className="underline decoration-[#d7d8cf] underline-offset-4 hover:decoration-[var(--accent)]">{r.destinationName}</Link></th>
              <td className="max-w-[240px] py-4 pr-4 text-[#3d4641]">{role === "main" ? r.submittedBy : r.status === "rejected" && r.reviewNote ? <span className="line-clamp-2">{r.reviewNote}</span> : "—"}</td>
              <td className="whitespace-nowrap py-4 pr-4 text-[#3d4641]">{formatDate(r.submittedAt ?? r.updatedAt)}</td>
              <td className="py-4 pr-4"><TypeBadge type={r.type as SubmissionType} /></td>
              <td className="py-4 pr-4"><StatusBadge status={r.status as SubmissionStatus} /></td>
              <td className="py-4">
                <span className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] font-bold">
                  <Link href={`/manage/submissions/${r.id}`}>View</Link>
                  {role === "main" && r.type === "update" && <Link href={`/manage/submissions/${r.id}#compare`}>Compare</Link>}
                  {role === "main" && r.status === "pending" && <Link href={`/manage/submissions/${r.id}#review-title`} className="text-[var(--accent)]">Approve / reject</Link>}
                  {role === "destination" && (r.status === "draft" || r.status === "rejected") && <Link href={`/manage/submissions/${r.id}`} className="text-[var(--accent)]">{r.status === "rejected" ? "Revise" : "Continue"}</Link>}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const actionText: Record<string, string> = {
  created: "started a draft",
  saved: "saved a draft",
  submitted: "submitted",
  resubmitted: "resubmitted",
  withdrawn: "withdrew",
  "delete-requested": "requested deletion of",
  approved: "approved",
  rejected: "rejected",
}
export function ActivityList({ items, empty }: { items: ActivityItem[]; empty: string }) {
  if (!items.length) return <p className="text-[13px]">{empty}</p>
  return (
    <ul className="m-0 list-none p-0">
      {items.map((a, i) => (
        <li key={`${a.submissionId}-${a.at}-${i}`} className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-[#d7d8cf] py-4 text-[13px]">
          <span>
            <strong>{a.actor.replace(/ \((Destination administrator|Main Administrator)\)$/, "")}</strong> {actionText[a.action] ?? a.action}{" "}
            <Link href={`/manage/submissions/${a.submissionId}`} className="underline underline-offset-4">{a.destination}</Link>
          </span>
          <span className="text-[12px] text-[#67706b]">{formatDate(a.at)}</span>
        </li>
      ))}
    </ul>
  )
}

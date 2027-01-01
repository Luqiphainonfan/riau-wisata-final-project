import Link from "next/link"
import { redirect } from "next/navigation"
import { getManageUser } from "@/lib/app-auth"
import { getDestinationAdminDashboard, getMainDashboard } from "@/lib/manage-data"
import { ActivityList, ManageHeader, Stat, SubmissionTable, formatDate } from "@/components/manage/server"
import { StatusBadge } from "@/components/manage/ui"
import type { SubmissionStatus, SubmissionType } from "@/lib/destination-input"

export default async function ManageDashboard() {
  const session = await getManageUser()
  if (!session) redirect("/manage/login")

  if (session.role === "main") {
    const d = await getMainDashboard(session)
    return (
      <>
        <ManageHeader session={session} current="dashboard" title="Overview">
          <Link className="button primary" href="/manage/submissions?status=pending">
            Review submissions <span aria-hidden="true">→</span>
          </Link>
        </ManageHeader>
        <div className="stat-grid">
          <Stat label="Total destinations" value={d.total} note="Published plus new ones in the pipeline" />
          <Stat label="Published destinations" value={d.destinations} note="Visible to the public" href="/admin/collections/destinations" />
          <Stat label="Pending approval" value={d.pending} note="Waiting for your decision" href="/manage/submissions?status=pending" />
          <Stat label="Draft destinations" value={d.draftDestinations} note="New destinations not yet submitted" href="/manage/submissions?status=draft&type=create" />
          <Stat label="Destination administrators" value={d.admins} href="/admin/collections/destination-admins" />
          <Stat label="Rejected submissions" value={d.rejected} href="/manage/submissions?status=rejected" />
        </div>

        <h2>Waiting for approval</h2>
        <SubmissionTable rows={d.pendingRows} role="main" empty="Nothing is waiting for approval." />
        <p className="!mt-4"><Link className="text-link" href="/manage/submissions?status=pending">Open the approval dashboard</Link></p>

        <div className="mt-16 grid gap-x-16 gap-y-12 lg:grid-cols-2">
          <section>
            <h2 className="!mt-0">Recent submissions</h2>
            {d.recent.length ? (
              <ul className="m-0 list-none p-0">
                {d.recent.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d7d8cf] py-4 text-[13px]">
                    <span>
                      <Link href={`/manage/submissions/${r.id}`} className="font-semibold underline underline-offset-4">{r.destinationName}</Link>
                      <small className="block text-[#67706b]">{r.submittedBy} · {formatDate(r.updatedAt)}</small>
                    </span>
                    <StatusBadge status={r.status as SubmissionStatus} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px]">No submissions yet. Create a destination administrator and assign destinations to get started.</p>
            )}
          </section>
          <section>
            <h2 className="!mt-0">Recent administrator activity</h2>
            <ActivityList items={d.activity} empty="No administrator activity yet." />
          </section>
        </div>

        <h2 className="mt-16">Quick navigation</h2>
        <div className="grid gap-px border border-[#d7d8cf] bg-[#d7d8cf] sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Destination Management", "/admin/collections/destinations"],
            ["Administrator Management", "/admin/collections/destination-admins"],
            ["Approval Management", "/manage/submissions?status=pending"],
            ["Things to Do", "/admin/collections/activities"],
            ["Stories", "/admin/collections/stories"],
            ["Homepage Management", "/admin/globals/home"],
            ["Media Management", "/admin/collections/media"],
            ["Payload admin dashboard", "/admin"],
          ].map(([label, href]) => (
            <a key={href} href={href} className="bg-[#f8f7f2] p-5 text-[13px] font-bold transition-colors hover:bg-white">
              {label} <span aria-hidden="true">↗</span>
            </a>
          ))}
        </div>
      </>
    )
  }

  const d = await getDestinationAdminDashboard(session)
  return (
    <>
      <ManageHeader session={session} current="dashboard" title={`Hello, ${session.user.name.split(" ")[0]}.`}>
        <Link className="button primary" href="/manage/submissions/new">
          Add new destination <span aria-hidden="true">+</span>
        </Link>
      </ManageHeader>
      <div className="stat-grid">
        <Stat label="Assigned destinations" value={d.assigned.length} href="/manage/destinations" />
        <Stat label="Published destinations" value={d.published} note="Assigned and live" />
        <Stat label="Pending submissions" value={d.pending} href="/manage/submissions?status=pending" />
        <Stat label="Rejected submissions" value={d.rejected} note="Need your attention" href="/manage/submissions?status=rejected" />
        <Stat label="Drafts" value={d.drafts} href="/manage/submissions?status=draft" />
        <Stat label="Approved" value={d.approved} href="/manage/submissions?status=approved" />
      </div>

      <div className="flex flex-wrap gap-4">
        <Link className="button dark" href="/manage/destinations">Manage my destinations</Link>
        <Link className="button dark" href="/manage/submissions">View submission status</Link>
      </div>

      {d.rejected > 0 && (
        <div className="notice error mt-8" role="status">
          {d.rejected} submission{d.rejected === 1 ? " was" : "s were"} returned with feedback. <Link className="underline" href="/manage/submissions?status=rejected">Read the feedback and resubmit</Link>.
        </div>
      )}

      <h2 className="mt-14">My destinations</h2>
      {d.assigned.length ? (
        <div className="management-list">
          {d.assigned.map((x) => (
            <article key={x.id} className="!grid-cols-[1fr_auto]">
              <div>
                <h2>{x.name}</h2>
                <p>{[x.region, x.category].filter(Boolean).join(" · ")}</p>
              </div>
              <span className="row-actions">
                {x.open ? <><StatusBadge status={x.open.status as SubmissionStatus} /><Link className="text-link" href={`/manage/submissions/${x.open.id}`}>Open</Link></> : <Link className="text-link" href={`/manage/submissions/new?destination=${x.id}`}>Propose changes</Link>}
              </span>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state !py-12" role="status">
          <p className="!m-0">No destinations are assigned to your account yet. Ask the Main Administrator, or propose a new destination.</p>
        </div>
      )}

      <div className="mt-14 grid gap-x-16 gap-y-12 lg:grid-cols-2">
        <section>
          <h2 className="!mt-0">Recent submissions</h2>
          <SubmissionTable rows={d.recent} role="destination" empty="You have not submitted anything yet." />
        </section>
        <section>
          <h2 className="!mt-0">Recent activity</h2>
          <ActivityList items={d.activity} empty="Nothing yet." />
        </section>
      </div>
    </>
  )
}

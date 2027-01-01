import Link from "next/link"
import { redirect } from "next/navigation"
import { getManageUser } from "@/lib/app-auth"
import { getDestinationAdminDashboard } from "@/lib/manage-data"
import { ManageHeader, formatDate } from "@/components/manage/server"
import { StatusBadge } from "@/components/manage/ui"
import { DeleteRequestButton } from "@/components/manage/OwnerActions"
import type { SubmissionStatus } from "@/lib/destination-input"

export default async function MyDestinationsPage() {
  const session = await getManageUser()
  if (!session) redirect("/manage/login")
  if (session.role === "main") redirect("/admin/collections/destinations")
  const d = await getDestinationAdminDashboard(session)
  return (
    <>
      <ManageHeader session={session} current="destinations" title="My destinations">
        <Link className="button primary" href="/manage/submissions/new">
          Add new destination <span aria-hidden="true">+</span>
        </Link>
      </ManageHeader>
      <p className="sample-note !max-w-xl !text-[13px]">
        You can propose changes to the destinations assigned to you. Nothing changes on the public website until the Main Administrator approves it.
      </p>
      {d.assigned.length ? (
        <div className="management-list">
          {d.assigned.map((x) => (
            <article key={x.id} className="!grid-cols-1 sm:!grid-cols-[1fr_auto]">
              <div>
                <h2>{x.name}</h2>
                <p>
                  {[x.region, x.category].filter(Boolean).join(" · ")} · last updated {formatDate(x.updatedAt)}
                </p>
                {x.open && (
                  <p className="!mt-2 flex flex-wrap items-center gap-3">
                    <StatusBadge status={x.open.status as SubmissionStatus} />
                    <span>{x.open.type === "delete" ? "Deletion request" : "Proposed changes"} in progress</span>
                  </p>
                )}
              </div>
              <span className="row-actions flex-wrap">
                <a className="text-link" href={`/destinations/${x.slug}`} target="_blank" rel="noreferrer">
                  View public page
                </a>
                {x.open ? (
                  <Link className="text-link" href={`/manage/submissions/${x.open.id}`}>
                    {x.open.status === "draft" ? "Continue draft" : "View submission"}
                  </Link>
                ) : (
                  <>
                    <Link className="text-link" href={`/manage/submissions/new?destination=${x.id}`}>
                      Propose changes
                    </Link>
                    <DeleteRequestButton destinationId={x.id} destinationName={x.name} />
                  </>
                )}
              </span>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state" role="status">
          <h2>No destinations assigned yet.</h2>
          <p>The Main Administrator assigns destinations to your account. You can still propose a brand-new destination.</p>
          <Link className="button dark" href="/manage/submissions/new">
            Propose a new destination
          </Link>
        </div>
      )}
    </>
  )
}

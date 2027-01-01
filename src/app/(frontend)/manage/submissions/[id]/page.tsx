import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { getManageUser } from "@/lib/app-auth"
import { getSubmission } from "@/lib/manage-data"
import { diffProposed, toId, type Change, type SubmissionStatus, type SubmissionType } from "@/lib/destination-input"
import { ActivityList, ManageHeader, formatDate } from "@/components/manage/server"
import { StatusBadge, TypeBadge } from "@/components/manage/ui"
import { CompareTable, ProposedList } from "@/components/manage/Compare"
import ReviewPanel from "@/components/manage/ReviewPanel"
import SubmissionForm from "@/components/manage/SubmissionForm"
import { DeleteDraftActions, WithdrawButton } from "@/components/manage/OwnerActions"

const banners: Record<string, string> = {
  submitted: "Submitted. The Main Administrator has been notified through the approval dashboard. You can withdraw it until it is reviewed.",
  saved: "Draft saved. Nothing is published until the Main Administrator approves it.",
  "reviewed=approve": "Approved. The public website now shows this information.",
  "reviewed=reject": "Rejected. The administrator can read your reason and resubmit.",
}

export default async function SubmissionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await getManageUser()
  if (!session) redirect("/manage/login")
  const id = toId((await params).id)
  if (id === null) notFound()
  const data = await getSubmission(session, id)
  if (!data) notFound()
  const { submission: s, row, proposed, base, liveSnapshot, photos, lookups } = data
  const query = await searchParams
  const banner = query.submitted ? banners.submitted : query.saved ? banners.saved : query.reviewed ? banners[`reviewed=${query.reviewed}`] : null
  const type = s.type as SubmissionType
  const status = s.status as SubmissionStatus
  const owner = session.role === "destination"
  const editable = owner && (status === "draft" || status === "rejected")

  // For an update, show what the published record has now (while pending) or had then (after a decision).
  let changes: Change[] = []
  let stale: string[] = []
  if (type === "update" && proposed) {
    const baseline = base ?? liveSnapshot
    if (baseline) {
      changes = diffProposed(baseline, proposed)
      if (status === "pending" && liveSnapshot && base) {
        const current = diffProposed(base, liveSnapshot).map((c) => c.key)
        stale = changes.filter((c) => current.includes(c.key)).map((c) => c.label)
        changes = changes.map((c) => ({ ...c, before: (liveSnapshot as unknown as Record<string, unknown>)[c.key] }))
      }
    }
  }
  const destinationName = row.destinationName
  const submitter = row.submittedBy

  return (
    <>
      <ManageHeader session={session} current="submissions" title={destinationName}>
        <span className="flex flex-wrap items-center gap-3">
          <TypeBadge type={type} />
          <StatusBadge status={status} />
        </span>
      </ManageHeader>
      <p className="!mt-0 text-[13px]">
        <Link href="/manage/submissions" className="underline underline-offset-4">← All submissions</Link>
        {" · "}Submission #{row.id} · by {submitter} · {s.submittedAt ? `submitted ${formatDate(s.submittedAt)}` : `updated ${formatDate(s.updatedAt)}`}
      </p>
      {banner && <div className="notice" role="status">{banner}</div>}

      {status === "rejected" && s.reviewNote && (
        <div className="notice error" role="alert">
          <strong>Rejected{s.reviewedAt ? ` on ${formatDate(s.reviewedAt)}` : ""}.</strong>
          <br />
          {s.reviewNote}
          {owner && <><br /><span className="text-[12px]">Revise the information below and submit it again.</span></>}
        </div>
      )}
      {status === "approved" && (
        <div className="notice" role="status">
          Approved{s.reviewedAt ? ` on ${formatDate(s.reviewedAt)}` : ""}.{s.reviewNote ? ` Note: ${s.reviewNote}` : ""}{" "}
          {type !== "delete" && typeof s.destination === "object" && s.destination && <a className="underline" href={`/destinations/${s.destination.slug}`}>View the public page</a>}
        </div>
      )}
      {status === "pending" && owner && (
        <div className="notice" role="status">This submission is waiting for the Main Administrator. It cannot be edited while it is under review.</div>
      )}
      {status === "pending" && stale.length > 0 && session.role === "main" && (
        <div className="notice error" role="alert">
          The published {stale.join(", ")} changed after this edit began. The comparison below shows today’s published values; approving replaces them with the proposed ones.
        </div>
      )}

      {type === "delete" ? (
        <section className="mt-8">
          <h2>Deletion request</h2>
          <div className="visitor-info">
            <dl>
              <div><dt>Destination</dt><dd>{typeof s.destination === "object" && s.destination ? <a className="underline" href={`/destinations/${s.destination.slug}`}>{destinationName}</a> : `${destinationName} (already removed)`}</dd></div>
              <div><dt>Reason given</dt><dd>{s.deleteReason || "—"}</dd></div>
            </dl>
          </div>
          {owner && status === "pending" && <div className="mt-6"><WithdrawButton id={row.id} /></div>}
          {owner && status === "draft" && <DeleteDraftActions id={row.id} />}
        </section>
      ) : editable && proposed ? (
        <SubmissionForm
          mode={type as "create" | "update"}
          submissionId={row.id}
          destinationId={typeof s.destination === "object" && s.destination ? String(s.destination.id) : null}
          destinationName={destinationName}
          initial={proposed}
          photos={photos}
          options={lookups}
          rejectedNote=""
        />
      ) : (
        proposed && (
          <section className="mt-8">
            {type === "update" ? (
              <>
                <h2 id="compare">Compare changes</h2>
                <p className="!mt-0 text-[13px]">
                  {status === "pending" ? "Left: what the public website shows now. Right: what will replace it." : "Left: the published information when the edit began. Right: what was proposed."}
                </p>
                <CompareTable changes={changes} lookups={lookups} photos={photos} beforeLabel={status === "pending" ? "Published now" : "Published at the time"} afterLabel="Proposed" />
              </>
            ) : (
              <>
                <h2>Proposed destination</h2>
                <p className="!mt-0 text-[13px]">A new destination. Nothing below is public until it is approved.</p>
                <ProposedList proposed={proposed} lookups={lookups} photos={photos} />
              </>
            )}
            {owner && status === "pending" && <div className="mt-8"><WithdrawButton id={row.id} /></div>}
          </section>
        )
      )}

      {session.role === "main" && status === "pending" && (
        <ReviewPanel id={row.id} type={type} submitterName={submitter} destinationName={destinationName} />
      )}

      <section className="mt-16">
        <h2>History</h2>
        <ActivityList
          items={(s.history ?? [])
            .map((h) => ({ at: h.at, actor: h.actor, action: h.action, destination: destinationName, submissionId: row.id, note: h.note }))
            .reverse()}
          empty="No history yet."
        />
      </section>
    </>
  )
}

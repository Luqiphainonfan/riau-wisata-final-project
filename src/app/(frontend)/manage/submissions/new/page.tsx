import { redirect } from "next/navigation"
import { getManageUser } from "@/lib/app-auth"
import { getFormOptions, photoViews } from "@/lib/manage-data"
import { getPayloadClient } from "@/lib/payload"
import { emptyProposed, toId } from "@/lib/destination-input"
import { snapshotOf } from "@/lib/destination-snapshot"
import { ManageHeader } from "@/components/manage/server"
import SubmissionForm from "@/components/manage/SubmissionForm"

export default async function NewSubmissionPage({ searchParams }: { searchParams: Promise<{ destination?: string }> }) {
  const session = await getManageUser()
  if (!session) redirect("/manage/login")
  if (session.role === "main") redirect("/admin/collections/destinations/create")
  const { destination } = await searchParams
  const payload = await getPayloadClient()
  const options = await getFormOptions()

  if (destination) {
    const id = toId(destination)
    const assigned = (session.user.assignedDestinations ?? []).map((d) => String(typeof d === "object" ? d.id : d))
    if (id === null || !assigned.includes(String(id))) redirect("/manage/destinations")
    // Continue an open submission instead of starting a second one.
    const open = await payload.find({
      collection: "destination-submissions",
      where: { and: [{ destination: { equals: id as number } }, { status: { in: ["draft", "pending"] } }] },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (open.docs[0]) redirect(`/manage/submissions/${open.docs[0].id}`)
    const live = await payload.findByID({ collection: "destinations", id: id as number, depth: 0, overrideAccess: true }).catch(() => null)
    if (!live) redirect("/manage/destinations")
    const initial = snapshotOf(live as never)
    return (
      <>
        <ManageHeader session={session} current="destinations" title={`Propose changes to ${live.name}`} />
        <p className="sample-note !max-w-xl !text-[13px]">
          Edit what has changed. The published page stays exactly as it is until the Main Administrator approves your changes.
        </p>
        <SubmissionForm
          mode="update"
          submissionId={null}
          destinationId={String(live.id)}
          destinationName={live.name}
          initial={initial}
          photos={await photoViews(payload, session, initial)}
          options={options}
          rejectedNote=""
        />
      </>
    )
  }
  return (
    <>
      <ManageHeader session={session} current="new" title="Propose a new destination" />
      <p className="sample-note !max-w-xl !text-[13px]">
        Fill in what you know. The destination is reviewed by the Main Administrator and appears in the public catalog only after approval.
      </p>
      <SubmissionForm mode="create" submissionId={null} destinationId={null} destinationName="" initial={emptyProposed()} photos={{}} options={options} rejectedNote="" />
    </>
  )
}

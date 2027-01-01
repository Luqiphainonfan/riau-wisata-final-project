import Image from "next/image"
import { FIELD_LABELS, type Change, type Id, type PhotoRef, type ProposedDestination } from "@/lib/destination-input"
import { wordDiff, type Segment } from "@/lib/word-diff"
import { photoKey, type Option, type PhotoView } from "@/lib/manage-data"

type Lookups = { regions: Option[]; categories: Option[]; activities: Option[] }
const nameOf = (list: Option[], id: Id | null) => (id === null ? "" : (list.find((o) => o.id === String(id))?.name ?? `#${id}`))

function Segments({ segments, tone }: { segments: Segment[]; tone: "del" | "add" }) {
  return (
    <>
      {segments.map((s, i) =>
        s.kind === "same" ? (
          <span key={i}>{s.text}</span>
        ) : tone === "del" ? (
          <del key={i} className="bg-[#f4c9bf] text-[#6e2416] no-underline decoration-[#a33224]">
            {s.text}
          </del>
        ) : (
          <ins key={i} className="bg-[#c5e3cd] text-[#164a2b] no-underline">
            {s.text}
          </ins>
        ),
      )}
    </>
  )
}

function Photo({ refs, photos }: { refs: PhotoRef[]; photos: Record<string, PhotoView> }) {
  if (!refs.length) return <span className="italic text-[#67706b]">None</span>
  return (
    <span className="flex flex-wrap gap-2">
      {refs.map((ref, i) => {
        const view = photos[photoKey(ref)]
        return view ? (
          <span key={i} className="block">
            <span className="relative block h-24 w-36 overflow-hidden bg-[#e4e5db]">
              <Image src={view.url} alt={view.alt} fill sizes="150px" className="object-cover" />
            </span>
            <span className="mt-1 block max-w-36 text-[11px] leading-tight text-[#67706b]">{view.pending ? "New upload" : "Published"} · {view.alt}</span>
          </span>
        ) : (
          <span key={i} className="text-[12px] text-[#67706b]">Photograph unavailable</span>
        )
      })}
    </span>
  )
}

function plain(key: keyof ProposedDestination, v: ProposedDestination[typeof key], lookups: Lookups): string {
  if (v === null || v === undefined || v === "") return ""
  if (key === "region") return nameOf(lookups.regions, v as Id)
  if (key === "category") return nameOf(lookups.categories, v as Id)
  if (key === "activities") return (v as Id[]).map((id) => nameOf(lookups.activities, id)).join(", ")
  return String(v)
}

/** A side-by-side comparison of changed fields, with the exact differences highlighted. */
export function CompareTable({ changes, lookups, photos, beforeLabel, afterLabel }: { changes: Change[]; lookups: Lookups; photos: Record<string, PhotoView>; beforeLabel: string; afterLabel: string }) {
  if (!changes.length) return <p className="notice">No fields differ.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
        <caption className="sr-only">Changed fields</caption>
        <thead>
          <tr className="border-b border-[#17211d] text-[11px] uppercase tracking-[.12em] text-[#67706b]">
            <th scope="col" className="w-[18%] py-3 pr-4 font-bold">Field</th>
            <th scope="col" className="w-[41%] py-3 pr-4 font-bold">{beforeLabel}</th>
            <th scope="col" className="w-[41%] py-3 font-bold">{afterLabel}</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c) => {
            const isPhoto = c.key === "image" || c.key === "gallery"
            const before = plain(c.key, c.before as never, lookups)
            const after = plain(c.key, c.after as never, lookups)
            const inline = !isPhoto && c.key !== "activities" && before && after ? wordDiff(before, after) : null
            const asRefs = (v: unknown): PhotoRef[] => (c.key === "image" ? (v ? [v as PhotoRef] : []) : ((v as { photo: PhotoRef }[]) ?? []).map((g) => g.photo))
            return (
              <tr key={c.key} className="border-b border-[#d7d8cf] align-top">
                <th scope="row" className="py-4 pr-4 font-bold text-[#17211d]">{FIELD_LABELS[c.key]}</th>
                <td className="whitespace-pre-line break-words bg-[#fbf1ee] p-4 text-[#3d4641]">
                  {isPhoto ? <Photo refs={asRefs(c.before)} photos={photos} /> : inline ? <Segments segments={inline.before} tone="del" /> : before || <em className="not-italic text-[#67706b]">Empty</em>}
                </td>
                <td className="whitespace-pre-line break-words bg-[#eef6f0] p-4 text-[#17211d]">
                  {isPhoto ? <Photo refs={asRefs(c.after)} photos={photos} /> : inline ? <Segments segments={inline.after} tone="add" /> : after || <em className="not-italic text-[#67706b]">Empty</em>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The full content of a new destination, shown as a labelled list. */
export function ProposedList({ proposed, lookups, photos }: { proposed: ProposedDestination; lookups: Lookups; photos: Record<string, PhotoView> }) {
  const rows = (Object.keys(FIELD_LABELS) as (keyof ProposedDestination)[]).map((key) => {
    if (key === "image") return [key, <Photo key={key} refs={proposed.image ? [proposed.image] : []} photos={photos} />] as const
    if (key === "gallery") return [key, <Photo key={key} refs={proposed.gallery.map((g) => g.photo)} photos={photos} />] as const
    return [key, plain(key, proposed[key] as never, lookups) || <em key={key} className="not-italic text-[#67706b]">Not provided</em>] as const
  })
  return (
    <dl className="m-0">
      {rows.map(([key, value]) => (
        <div key={key} className="grid gap-1 border-t border-[#d7d8cf] py-4 sm:grid-cols-[220px_1fr] sm:gap-6">
          <dt className="text-[12px] font-bold">{FIELD_LABELS[key]}</dt>
          <dd className="m-0 whitespace-pre-line break-words text-[13px] text-[#3d4641]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

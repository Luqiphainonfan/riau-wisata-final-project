import type { WidgetServerProps } from "payload"
import { includeUnassigned } from "../lib/tourism-statistics"
import { getAdminWidgetStats } from "../lib/manage-data"
import "./tourism-admin.css"

const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
})
const formatDate = (value?: string | null) => {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? dateFormat.format(date) : "—"
}

export default async function TourismOverview({
  req,
  user,
}: WidgetServerProps) {
  if (user?.collection !== "admins") return null
  const payload = req.payload
  const options = { overrideAccess: false, user, req } as const
  const [total, published, drafts, activityCount, regions, categories] =
    await Promise.all([
      payload.count({ collection: "destinations", ...options }),
      payload.count({
        collection: "posts",
        where: { _status: { equals: "published" } },
        ...options,
      }),
      payload.count({
        collection: "posts",
        where: { _status: { equals: "draft" } },
        ...options,
      }),
      payload.count({ collection: "activities", ...options }),
      payload.find({
        collection: "regions",
        pagination: false,
        depth: 0,
        sort: "name",
        ...options,
      }),
      payload.find({
        collection: "categories",
        pagination: false,
        depth: 0,
        sort: "name",
        ...options,
      }),
    ])
  const admin = await getAdminWidgetStats(payload, user)
  const [groups, recentDestinations, recentPosts] = await Promise.all([
    Promise.all([
      ...regions.docs.map(async (r) => ({
        label: r.name,
        group: "Kabupaten/kota",
        count: (
          await payload.count({
            collection: "destinations",
            where: { region: { equals: r.id } },
            ...options,
          })
        ).totalDocs,
      })),
      ...categories.docs.map(async (c) => ({
        label: c.name,
        group: "Category",
        count: (
          await payload.count({
            collection: "destinations",
            where: { category: { equals: c.id } },
            ...options,
          })
        ).totalDocs,
      })),
    ]),
    payload.find({
      collection: "destinations",
      sort: "-updatedAt",
      limit: 5,
      depth: 0,
      select: { name: true, updatedAt: true },
      ...options,
    }),
    payload.find({
      collection: "posts",
      sort: "-updatedAt",
      limit: 5,
      depth: 0,
      draft: true,
      select: { title: true, updatedAt: true, _status: true },
      ...options,
    }),
  ])
  const stats = includeUnassigned(total.totalDocs, groups)
  const recent = [
    ...recentDestinations.docs.map((d) => ({
      id: d.id,
      title: d.name,
      kind: "Destination",
      href: `/admin/collections/destinations/${d.id}`,
      updatedAt: d.updatedAt,
    })),
    ...recentPosts.docs.map((p) => ({
      id: p.id,
      title: p.title,
      kind: p._status === "published" ? "Post" : "Post · draft",
      href: `/admin/collections/posts/${p.id}`,
      updatedAt: p.updatedAt,
    })),
  ]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6)
  const summary = [
    ["Destinations", total.totalDocs],
    ["Destination administrators", admin.admins],
    ["Pending approval", admin.pending],
    ["Draft new destinations", admin.drafts],
    ["Rejected submissions", admin.rejected],
    ["Published news posts", published.totalDocs],
    ["Draft news posts", drafts.totalDocs],
    ["Things to Do groups", activityCount.totalDocs],
  ] as const
  return (
    <section className="tourism-overview">
      <p>WISATA RIAU · Content workspace</p>
      <h2>Care for the next discovery.</h2>
      <nav className="tourism-actions" aria-label="Quick links">
        <a className="tourism-primary" href="/manage/submissions?status=pending">
          Review approvals{admin.pending ? ` (${admin.pending})` : ""}
        </a>
        <a href="/admin/collections/destinations">Destination management</a>
        <a href="/admin/collections/destination-admins">Administrator management</a>
        <a href="/manage/submissions">Approval management</a>
        <a href="/admin/collections/activities">Things to Do</a>
        <a href="/admin/collections/stories">Stories</a>
        <a href="/admin/globals/home">Homepage management</a>
        <a href="/admin/collections/media">Media management</a>
        <a href="/admin/collections/destinations/create">Add destination</a>
        <a href="/destinations">View public catalog</a>
      </nav>
      <div className="tourism-stat-grid">
        {summary.map(([label, count]) => (
          <article key={label}>
            <small>{label}</small>
            <strong>{count}</strong>
          </article>
        ))}
      </div>
      {!total.totalDocs && (
        <p>No destinations yet. Add your first destination to begin.</p>
      )}
      <h3>Recent submissions</h3>
      {admin.recent.length ? (
        <ul className="tourism-recent">
          {admin.recent.map((s) => (
            <li key={s.id}>
              <a href={`/manage/submissions/${s.id}`}>{s.destinationName || "Untitled destination"}</a>
              <span>
                {s.type} · {s.status} · {formatDate(s.updatedAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No destination administrator has submitted anything yet.</p>
      )}
      <h3>Recent administrator activity</h3>
      {admin.activity.length ? (
        <ul className="tourism-recent">
          {admin.activity.map((a, i) => (
            <li key={`${a.id}-${a.at}-${i}`}>
              <a href={`/manage/submissions/${a.id}`}>
                {a.actor.replace(/ \((Destination administrator|Main Administrator)\)$/, "")} · {a.action} · {a.destination}
              </a>
              <span>{formatDate(a.at)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No administrator activity yet.</p>
      )}
      <h3>Destinations by region and category</h3>
      <div className="tourism-stat-grid">
        {stats.map((g) => (
          <article key={`${g.group}-${g.label}`}>
            <small>{g.group}</small>
            <h4>{g.label}</h4>
            <strong>{g.count}</strong>
          </article>
        ))}
      </div>
      <h3>Recently updated</h3>
      {recent.length ? (
        <ul className="tourism-recent">
          {recent.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              <a href={item.href}>{item.title || "Untitled"}</a>
              <span>
                {item.kind} · {formatDate(item.updatedAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing has been edited yet.</p>
      )}
    </section>
  )
}

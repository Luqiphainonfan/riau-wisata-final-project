import type { Metadata } from "next"
import { ActivityCard } from "@/components/ActivityViews"
import { getActivities } from "@/lib/tourism"

export const metadata: Metadata = {
  title: "Things to do in Riau — Wisata Riau",
  description: "Browse Riau destinations by the kind of trip you want to take.",
}

export default async function ThingsToDoPage() {
  const activities = await getActivities()
  return (
    <section className="sprint-page">
      <div className="catalog-heading">
        <span className="eyebrow" data-wire-label="Section label">
          Travel by interest
        </span>
        <h1 data-wire-label="Page title">
          Things to <em>do.</em>
        </h1>
        <p data-wire-label="Page description">
          Choose what you want to feel, taste or see, then open the destinations
          that fit. Groups are editorial themes; confirm access and visitor
          details locally before you go.
        </p>
      </div>
      {activities.length ? (
        <div className="destination-grid">
          {activities.map((a) => (
            <ActivityCard key={a.id} activity={a} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <h2>Activity groups are coming soon</h2>
          <p>In the meantime, browse every destination in the catalog.</p>
          <a className="button dark" href="/destinations">
            Browse destinations
          </a>
        </div>
      )}
    </section>
  )
}

import type { Metadata } from "next"
import TripPlanner from "@/components/TripPlanner"
import { getPlannerData } from "@/lib/tourism"

export const metadata: Metadata = {
  title: "Plan your trip to Riau — Wisata Riau",
  description:
    "Build a day-by-day Riau itinerary from real destinations, edit it, and download it as a PDF travel guide.",
}

export default async function PlanYourTripPage() {
  const data = await getPlannerData()
  return (
    <section className="sprint-page trip-page">
      <div className="catalog-heading trip-hero">
        <span className="eyebrow">Plan your trip</span>
        <h1>
          Your Riau itinerary, <em>day by day.</em>
        </h1>
        <p>
          Tell us when you travel and what you love, choose the places you want
          to see, and we will arrange them into a realistic plan. Edit it
          freely, then download a printable PDF guide. Everything works on this
          device, with no account needed.
        </p>
        <a className="button dark" href="#planner">
          Start planning <span aria-hidden="true">↓</span>
        </a>
      </div>
      {data.destinations.length ? (
        <TripPlanner
          destinations={data.destinations}
          regions={data.regions}
          categories={data.categories}
        />
      ) : (
        <div className="empty-state" role="alert">
          <h2>The destinations could not be loaded.</h2>
          <p>
            No destinations were found in the local database. Run{" "}
            <code>pnpm local:init</code> to restore them, then reload this page.
          </p>
        </div>
      )}
    </section>
  )
}

import type { Metadata } from "next"
import StoriesBrowser from "@/components/StoryViews"
import { getStories } from "@/lib/tourism"

export const metadata: Metadata = {
  title: "Stories from Riau — Wisata Riau",
  description:
    "Curated stories, news and travel inspiration from Riau: short summaries with links to the original articles.",
}

export default async function StoriesPage() {
  const stories = await getStories()
  return (
    <section className="sprint-page mag-page">
      <div className="catalog-heading mag-hero">
        <span className="eyebrow">Stories</span>
        <h1>
          Riau, told through <em>its people and places.</em>
        </h1>
        <p>
          A curated reading list of festivals, heritage, nature and travel news
          from across Riau. Each card is a short summary in Bahasa Indonesia
          that links to the original report, so you can read the full story at
          the source.
        </p>
      </div>
      {stories.length ? (
        <StoriesBrowser stories={stories} />
      ) : (
        <div className="empty-state" role="alert">
          <h2>The stories could not be loaded.</h2>
          <p>
            No stories were found in the local database. Run{" "}
            <code>pnpm local:init</code> to restore the curated stories, then
            reload this page.
          </p>
        </div>
      )}
    </section>
  )
}

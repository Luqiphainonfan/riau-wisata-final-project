"use client"
import { useState } from "react"
import Image from "next/image"
import { storyCategoryLabels, type StoryView } from "@/lib/destinations"

const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "UTC" })
const formatDate = (iso: string) => dateFormat.format(new Date(iso))

function StoryImage({ story, sizes, priority }: { story: StoryView; sizes: string; priority?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (failed || !story.image) return <span className="mag-fallback">{story.title}</span>
  return (
    <Image
      src={story.image}
      alt={story.imageAlt}
      width={1600}
      height={1067}
      sizes={sizes}
      priority={priority}
      onError={() => setFailed(true)}
    />
  )
}

function Credit({ story }: { story: StoryView }) {
  if (!story.imageCredit) return null
  return story.imageCreditUrl ? (
    <a className="mag-credit" href={story.imageCreditUrl} target="_blank" rel="noopener noreferrer">
      {story.imageCredit}
    </a>
  ) : (
    <span className="mag-credit">{story.imageCredit}</span>
  )
}

function SourceLine({ story }: { story: StoryView }) {
  return (
    <p className="mag-source">
      <strong>{story.sourceName}</strong>
      <span aria-hidden="true"> · </span>
      <time dateTime={story.publishedOn.slice(0, 10)}>{formatDate(story.publishedOn)}</time>
    </p>
  )
}

function ReadLink({ story }: { story: StoryView }) {
  return (
    <a
      className="mag-read"
      href={story.sourceUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Read original article: ${story.originalTitle} (${story.sourceName}, opens in a new tab)`}
    >
      Read original article <span aria-hidden="true">↗</span>
    </a>
  )
}

function FeaturedStory({ story }: { story: StoryView }) {
  return (
    <article className="mag-feature" data-testid="featured-story">
      <figure className="mag-feature-media">
        <div className="mag-frame">
          <StoryImage story={story} priority sizes="(max-width: 900px) 100vw, 60vw" />
        </div>
        <figcaption>
          <Credit story={story} />
        </figcaption>
      </figure>
      <div className="mag-feature-copy">
        <span className="eyebrow">Featured · {story.categoryLabel}</span>
        <h2 lang="id">{story.title}</h2>
        <p lang="id" className="mag-summary">{story.summary}</p>
        <SourceLine story={story} />
        <p className="mag-original">Original report: <cite>{story.originalTitle}</cite></p>
        <ReadLink story={story} />
      </div>
    </article>
  )
}

function StoryCard({ story }: { story: StoryView }) {
  return (
    <article className="mag-card" data-testid="story-card">
      <figure className="mag-card-media">
        <div className="mag-frame">
          <StoryImage story={story} sizes="(max-width: 620px) 100vw, (max-width: 900px) 50vw, 33vw" />
        </div>
        <figcaption>
          <Credit story={story} />
        </figcaption>
      </figure>
      <div className="mag-card-copy">
        <span className="eyebrow">{story.categoryLabel}</span>
        <h3 lang="id">{story.title}</h3>
        <p lang="id" className="mag-summary">{story.summary}</p>
        <SourceLine story={story} />
        <ReadLink story={story} />
      </div>
    </article>
  )
}

export default function StoriesBrowser({ stories }: { stories: StoryView[] }) {
  const [category, setCategory] = useState("all")
  const counts = stories.reduce<Record<string, number>>((acc, s) => ({ ...acc, [s.category]: (acc[s.category] ?? 0) + 1 }), {})
  const categories = Object.keys(storyCategoryLabels).filter((c) => counts[c])
  const featured = stories.find((s) => s.featured) ?? stories[0]
  const showFeature = category === "all" && featured
  const visible = stories.filter((s) => (category === "all" ? s.id !== featured?.id : s.category === category))

  return (
    <>
      {showFeature && <FeaturedStory story={featured} />}
      <div className="mag-filters" role="group" aria-label="Filter stories by category">
        {["all", ...categories].map((c) => (
          <button
            key={c}
            type="button"
            className="mag-chip"
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
          >
            {c === "all" ? "All stories" : storyCategoryLabels[c]}
            <span aria-hidden="true">{c === "all" ? stories.length : counts[c]}</span>
          </button>
        ))}
      </div>
      <p className="results-meta" aria-live="polite">
        <span>
          {category === "all"
            ? `${stories.length} curated stories`
            : `${visible.length} ${visible.length === 1 ? "story" : "stories"} in ${storyCategoryLabels[category]}`}
        </span>
        <span>Summaries are our own; facts belong to the original publishers.</span>
      </p>
      {visible.length ? (
        <div className="mag-grid">
          {visible.map((s) => (
            <StoryCard key={s.id} story={s} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <h2>No stories in this category yet</h2>
          <button className="button dark" onClick={() => setCategory("all")}>
            Show all stories
          </button>
        </div>
      )}
    </>
  )
}

"use client"
import { useEffect, useState } from "react"
import Image from "next/image"
import {
  coordinatesLabel,
  directionsURL,
  mapsURL,
  osmEmbedURL,
  osmURL,
  validUrl,
  type Destination,
} from "@/lib/destinations"
export function Picture({ destination, priority = false }: { destination: Destination; priority?: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="destination-image" data-wire-image="Image">
      {failed || !destination.image ? (
        // A clearly identified placeholder: never another destination's photograph.
        <span className="placeholder-photo" role="img" aria-label={`Placeholder: no verified photograph of ${destination.name} is available yet`}>
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="1" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-8 8" /></svg>
          <strong>Photograph coming soon</strong>
          <small>Placeholder · no verified photo yet</small>
        </span>
      ) : (
        <Image
          width={1200}
          height={800}
          src={destination.image}
          alt={destination.imageAlt || `Photograph of ${destination.name}`}
          onError={() => setFailed(true)}
          loading={priority ? "eager" : "lazy"}
          sizes="(max-width: 620px) 100vw, (max-width: 900px) 50vw, 33vw"
        />
      )}
    </div>
  )
}
export function Card({ destination: d }: { destination: Destination }) {
  return (
    <article className="destination-card">
      <a href={`/destinations/${d.slug}`} aria-label={`View ${d.name}`}>
        <Picture destination={d} />
      </a>
      <div className="destination-copy">
        <span className="eyebrow" data-wire-label="Location and category">
          {d.location} · {d.category}
        </span>
        <h2 data-wire-label="Destination name">
          <a href={`/destinations/${d.slug}`}>{d.name}</a>
        </h2>
        <p data-wire-label="Short description">{d.summary}</p>
        <a
          className="text-link"
          href={`/destinations/${d.slug}`}
          data-wire-label="Details link"
        >
          View Details <span aria-hidden="true">↗</span>
        </a>
      </div>
    </article>
  )
}
const NA = "Information not available"

function InfoIcon({ name }: { name: "clock" | "ticket" | "facilities" | "phone" | "globe" | "pin" | "compass" }) {
  const paths: Record<string, React.ReactNode> = {
    clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
    ticket: (<><path d="M3 9a2 2 0 0 0 0 6v3h18v-3a2 2 0 0 1 0-6V6H3z" /><path d="M14 6v12" strokeDasharray="2 2" /></>),
    facilities: (<><path d="M4 21V8l8-5 8 5v13" /><path d="M9 21v-6h6v6" /></>),
    phone: (<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />),
    globe: (<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" /></>),
    pin: (<><path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>),
    compass: (<><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>),
  }
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  )
}

// The OpenStreetMap embed needs the internet; offline (or if it is blocked) the directions links still work.
function LocationMap({ destination: d }: { destination: Destination }) {
  const [online, setOnline] = useState<boolean | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener("online", update)
    window.addEventListener("offline", update)
    return () => {
      window.removeEventListener("online", update)
      window.removeEventListener("offline", update)
    }
  }, [])
  const src = osmEmbedURL(d)
  if (!src) return null
  return (
    <div className="location-map">
      {online ? (
        <iframe title={`Map showing ${d.name}`} src={src} loading="lazy" referrerPolicy="no-referrer" onLoad={() => setLoaded(true)} />
      ) : (
        <p className="location-map-offline">{online === null ? "Loading map…" : "The interactive map needs an internet connection. Directions links are still shown below."}</p>
      )}
      {online && !loaded && <p className="location-map-offline">Loading map…</p>}
    </div>
  )
}

export function Detail({
  destination: d,
  related,
}: {
  destination: Destination
  related: Destination[]
}) {
  const directions = directionsURL(d)
  const osm = osmURL(d)
  const addressLink = !directions ? mapsURL(d) : ""
  const facilities = d.facilities.split(/\r?\n|;/).map((f) => f.trim()).filter(Boolean)
  const website = d.website && validUrl(d.website) ? d.website : ""
  const hasCoordinates = Boolean(directions)
  return (
    <section className="sprint-page detail-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a>
        <span>/</span>
        <a href="/destinations">Destinations</a>
        <span>/</span>
        <span>{d.name}</span>
      </nav>

      {/* A. Overview */}
      <span className="eyebrow" data-wire-label="Location and category">
        {d.location} · {d.category}
      </span>
      <h1 data-wire-label="Page title">{d.name}</h1>
      <p className="detail-intro" data-wire-label="Short description">
        {d.summary}
      </p>
      <Picture destination={d} priority />
      <p className="sample-note" data-wire-label="Image caption">
        {d.imageCredit && (
          <>
            {d.imageSourceUrl && validUrl(d.imageSourceUrl) ? (
              <a href={d.imageSourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
                {d.imageCredit}
              </a>
            ) : (
              d.imageCredit
            )}
            {" · "}
          </>
        )}
        {d.informationNote ||
          "Confirm access, opening hours and visitor information with local sources before travelling."}
      </p>

      <article className="detail-overview">
        <span className="eyebrow" data-wire-label="Section label">
          A closer look
        </span>
        <h2 data-wire-label="Section title">About {d.name}.</h2>
        <p className="long-description" data-wire-label="Full description">
          {d.description}
        </p>
      </article>

      {/* B. Location */}
      <section className="detail-block" aria-labelledby="location-title">
        <span className="eyebrow">Location</span>
        <h2 id="location-title">How to get there.</h2>
        <div className="location-grid">
          <dl className="info-list">
            <div>
              <dt><InfoIcon name="pin" /> Address</dt>
              <dd>{d.address || NA}</dd>
            </div>
            <div>
              <dt><InfoIcon name="compass" /> Coordinates</dt>
              <dd>{hasCoordinates ? coordinatesLabel(d) : "Coordinates not available"}</dd>
            </div>
            <div>
              <dt>Region</dt>
              <dd>{d.location}</dd>
            </div>
          </dl>
          <div>
            {hasCoordinates ? (
              <>
                <LocationMap destination={d} />
                <p className="map-actions">
                  <a className="button dark" href={directions} target="_blank" rel="noopener noreferrer">
                    Get directions <span aria-hidden="true">↗</span>
                  </a>
                  <a className="text-link" href={osm} target="_blank" rel="noopener noreferrer">
                    Open in OpenStreetMap
                  </a>
                </p>
              </>
            ) : (
              <div className="map-missing">
                <p>No coordinates have been published for this destination, so no map is shown.</p>
                {addressLink && (
                  <a className="text-link" href={addressLink} target="_blank" rel="noopener noreferrer">
                    Search the address on Google Maps
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* C. Visitor information */}
      <section className="detail-block" aria-labelledby="visit-title">
        <span className="eyebrow">Visitor information</span>
        <h2 id="visit-title">Plan your visit.</h2>
        <div className="visit-grid">
          <div className="visit-card">
            <h3><InfoIcon name="clock" /> Opening hours</h3>
            <p className={d.hours ? "" : "is-missing"}>{d.hours || NA}</p>
          </div>
          <div className="visit-card">
            <h3><InfoIcon name="ticket" /> Entrance fee</h3>
            <p className={d.fee ? "" : "is-missing"}>{d.fee || NA}</p>
          </div>
          <div className="visit-card">
            <h3><InfoIcon name="facilities" /> Facilities</h3>
            {facilities.length ? (
              <ul>
                {facilities.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            ) : (
              <p className="is-missing">{NA}</p>
            )}
          </div>
          <div className="visit-card">
            <h3><InfoIcon name="phone" /> Contact</h3>
            <p className={d.contact ? "" : "is-missing"}>{d.contact || NA}</p>
          </div>
          <div className="visit-card">
            <h3><InfoIcon name="globe" /> Official website</h3>
            {website ? (
              <p>
                <a href={website} target="_blank" rel="noopener noreferrer">
                  {website.replace(/^https?:\/\//, "").replace(/\/$/, "")} ↗
                </a>
              </p>
            ) : (
              <p className="is-missing">{NA}</p>
            )}
          </div>
        </div>
        <p className="sample-note">Opening hours, fees and facilities can change. Confirm with the destination before you travel.</p>
      </section>

      {/* D. Additional information */}
      {(d.activities?.length ?? 0) > 0 && (
        <section className="detail-block" aria-labelledby="todo-title">
          <span className="eyebrow">Things to do</span>
          <h2 id="todo-title">What you can do here.</h2>
          <p className="activity-tags">
            {(d.activities ?? []).map((a) => (
              <a key={a.slug} href={`/things-to-do/${a.slug}`}>
                {a.name}
              </a>
            ))}
          </p>
        </section>
      )}
      {d.gallery.length > 0 && (
        <section className="detail-block" aria-labelledby="gallery-title">
          <span className="eyebrow">Photography</span>
          <h2 id="gallery-title">More photographs.</h2>
          <ul className="gallery-grid">
            {d.gallery.map((g, i) => (
              <li key={`${g.url}-${i}`}>
                <div className="gallery-photo">
                  <Image src={g.url} alt={g.alt || g.caption || `Photograph of ${d.name}`} fill sizes="(max-width: 620px) 100vw, 33vw" />
                </div>
                {(g.caption || g.credit) && <small>{[g.caption, g.credit].filter(Boolean).join(" · ")}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {related.length > 0 && (
        <section className="related">
          <span className="eyebrow" data-wire-label="Section label">
            More in {d.location}
          </span>
          <h2 data-wire-label="Section title">Keep exploring.</h2>
          <div className="destination-grid">
            {related.slice(0, 3).map((r) => (
              <Card destination={r} key={r.id} />
            ))}
          </div>
        </section>
      )}
      <p>
        <a className="text-link" href="/destinations">
          ← Back to Destinations
        </a>
      </p>
    </section>
  )
}

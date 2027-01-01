"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import Image from "next/image"

type IconName = "arrow" | "chevron" | "close" | "globe" | "menu" | "search"

const regions = [
  { name: "Dumai", x: 73, y: 15 },
  { name: "Siak", x: 66, y: 32 },
  { name: "Pekanbaru", x: 58, y: 49 },
  { name: "Pelalawan", x: 49, y: 65 },
  { name: "Kampar", x: 32, y: 73 },
  { name: "Rokan Hulu", x: 20, y: 86 },
]

function Icon({ name, size = 20 }: {
  name: IconName
  size?: number
}) {
  const paths: Record<IconName, React.ReactNode> = {
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    chevron: <path d="m8 10 4 4 4-4" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c3 3.3 3 14.7 0 18M12 3c-3 3.3-3 14.7 0 18" />
      </>
    ),
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
  }

  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width={size}
    >
      {paths[name]}
    </svg>
  )
}

function Logo() {
  return (
    <a className="logo" href="/" aria-label="Wisata Riau home">
      <span className="logo-mark">
        <span />
      </span>
      <span>
        <strong>WISATA</strong>
        <small>RIAU</small>
      </span>
    </a>
  )
}

function App({
  children,
  photos,
  seasons,
}: {
  children: React.ReactNode
  photos: Record<string, string>
  seasons: {
    month: string
    place: string
    image: string
  }[]
}) {
  const path = usePathname()
  const [wireframe, setWireframe] = useState(false)
  const [device, setDevice] = useState<"responsive" | "mobile">("responsive")
  const [accent, setAccent] = useState("coral")
  const [menuOpen, setMenuOpen] = useState(false)
  // Escape closes the mobile menu, as keyboard users expect.
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [menuOpen])
  const [activeRegion, setActiveRegion] = useState("Pekanbaru")

  return (
    <main
      className={`app accent-${accent} ${wireframe ? "is-wireframe" : ""}`}
      id="top"
    >
      <aside className="studio-bar" aria-label="Preview customization">
        <div className="studio-label">
          <span className="studio-dot" />
          <strong>Page studio</strong>
          <span className="hide-small">Customize this concept</span>
        </div>
        <div className="studio-controls">
          <div className="segmented" aria-label="Design fidelity">
            <button
              className={!wireframe ? "active" : ""}
              onClick={() => setWireframe(false)}
            >
              Mockup
            </button>
            <button
              className={wireframe ? "active" : ""}
              onClick={() => setWireframe(true)}
            >
              Wireframe
            </button>
          </div>
          <div className="swatches" aria-label="Choose accent color">
            {["coral", "indigo", "forest"].map((color) => (
              <button
                aria-label={`${color} color theme`}
                className={`${color} ${accent === color ? "active" : ""}`}
                key={color}
                onClick={() => setAccent(color)}
              />
            ))}
          </div>
          <div className="segmented devices" aria-label="Preview size">
            <button
              aria-label="Responsive preview"
              className={device === "responsive" ? "active" : ""}
              onClick={() => setDevice("responsive")}
            >
              Web
            </button>
            <button
              aria-label="Mobile preview"
              className={device === "mobile" ? "active" : ""}
              onClick={() => setDevice("mobile")}
            >
              Mobile
            </button>
          </div>
        </div>
      </aside>

      <div
        className={`site-frame ${device === "mobile" ? "mobile-frame" : ""}`}
      >
        <header className="site-header">
          <div className="utility">
            <span>Independent travel guide · Verify before visiting</span>
            <div>
              <a href="/stories">Stories</a>
              <a href="/plan-your-trip">Plan responsibly</a>
              <a href="/admin">Admin workspace</a>
              <span aria-label="Language: English">
                <Icon name="globe" size={16} /> EN
              </span>
            </div>
          </div>
          <nav className="nav">
            <Logo />
            <div className="nav-links">
              <a href="/destinations">
                <span className="fg-inline-bold" data-fge-id="fge-197">
                  Destinations
                </span>
              </a>
              <a href="/things-to-do">Things to do</a>
              <a href="/plan-your-trip">Plan your trip</a>
              <a href="/stories">Stories</a>
            </div>
            <div className="nav-actions">
              <form
                className="search-field"
                action="/destinations"
                role="search"
              >
                <Icon name="search" />
                <input
                  aria-label="Search destinations"
                  placeholder="Search"
                  type="search"
                  name="q"
                />
              </form>
              <button
                className="menu-button"
                onClick={() => setMenuOpen(!menuOpen)}
                aria-label={menuOpen ? "Close menu" : "Open menu"}
                aria-expanded={menuOpen}
                aria-controls="mobile-menu"
              >
                <Icon name={menuOpen ? "close" : "menu"} />
              </button>
            </div>
          </nav>
          {menuOpen && (
            <div className="mobile-menu" id="mobile-menu">
              <a href="/destinations" onClick={() => setMenuOpen(false)}>
                Destinations
              </a>
              <a href="/things-to-do" onClick={() => setMenuOpen(false)}>
                Things to do
              </a>
              <a href="/plan-your-trip" onClick={() => setMenuOpen(false)}>
                Plan your trip
              </a>
              <a href="/stories" onClick={() => setMenuOpen(false)}>
                Stories
              </a>
              <a href="/admin">Admin workspace</a>
            </div>
          )}
        </header>

        {path !== "/" ? (
          children
        ) : (
          <>
            <section className="hero">
              <div className="image-fill">
                {photos.hero && (
                  <Image
                    src={photos.hero}
                    alt="Illustrative Riau travel photography"
                    fill
                    loading="eager"
                    sizes={device === "mobile" ? "(max-width: 620px) 100vw, 430px" : "100vw"}
                  />
                )}
              </div>
              <div className="hero-shade" />
              <div className="hero-content">
                <span className="eyebrow light" data-wire-label="Eyebrow label">
                  The heart of Riau · Indonesia
                </span>
                <h1 data-wire-label="Page title">
                  Discover the
                  <br />
                  warmth of Riau.
                </h1>
                <p data-wire-label="Supporting description">
                  Malay heritage, river journeys, vibrant flavors, and welcoming
                  city life—begin your Sumatra story in Pekanbaru.
                </p>
                <a
                  className="button primary"
                  data-wire-label="Primary button"
                  href="#highlights"
                >
                  Explore Pekanbaru <Icon name="arrow" />
                </a>
              </div>
              <div className="hero-meta">
                <span data-wire-label="Location metadata">
                  0.5071° N · 101.4478° E
                </span>
                <span data-wire-label="Location name">Pekanbaru, Riau</span>
              </div>
              <div className="scroll-cue" data-wire-label="Scroll indicator">
                <span /> Scroll to discover
              </div>
            </section>

            <section className="intro section-pad">
              <span className="eyebrow" data-wire-label="Section label">
                Your gateway to Riau
              </span>
              <div className="intro-grid">
                <h2 data-wire-label="Section title">
                  Meet the city.
                  <br />
                  <em>Feel the culture.</em>
                </h2>
                <div>
                  <p data-wire-label="Section description">
                    Discover Pekanbaru through Malay architecture, lively food
                    markets, local craft, and easy journeys into the wider
                    province.
                  </p>
                  <a
                    className="text-link"
                    data-wire-label="Text link"
                    href="#regions"
                  >
                    Start planning your journey <Icon name="arrow" size={18} />
                  </a>
                </div>
              </div>
            </section>

            <section className="highlights section-pad" id="highlights">
              <div className="section-head">
                <div>
                  <span className="eyebrow" data-wire-label="Section label">
                    What to explore
                  </span>
                  <h2 data-wire-label="Section title">Riau highlights</h2>
                </div>
                <p data-wire-label="Section description">
                  Four sides of Riau worth traveling for.
                </p>
              </div>
              <div className="season-grid">
                {seasons.map((season, index) => (
                  <article className="season-card" key={season.month}>
                    <div className="image-fill">
                      {season.image && (
                        <Image
                          src={season.image}
                          alt={`Illustrative photography for ${season.place}`}
                          fill
                          sizes="(max-width: 768px) 100vw, 25vw"
                        />
                      )}
                    </div>
                    <div className="card-shade" />
                    <span className="card-number" data-wire-label="Card number">
                      0{index + 1}
                    </span>
                    <div className="card-content">
                      <span data-wire-label="Card label">{season.place}</span>
                      <h3 data-wire-label="Card title">{season.month}</h3>
                      <button
                        onClick={() =>
                          window.location.assign(
                            `/destinations?location=${encodeURIComponent(season.place)}`,
                          )
                        }
                        aria-label={`Explore ${season.month}`}
                        data-wire-label="Icon button"
                      >
                        <Icon name="arrow" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="regions section-pad" id="regions">
              <div className="section-head">
                <div>
                  <span className="eyebrow" data-wire-label="Section label">
                    Choose your direction
                  </span>
                  <h2 data-wire-label="Section title">Explore Riau</h2>
                </div>
                <p data-wire-label="Section description">
                  From Pekanbaru city life to rivers, coast, and highland
                  escapes.
                </p>
              </div>
              <div className="region-explorer">
                <div className="region-story">
                  <div className="region-photo image-fill">
                    {(photos.city || photos.highlands) && (
                      <Image
                        src={
                          activeRegion === "Pekanbaru"
                            ? photos.city
                            : photos.highlands || photos.city
                        }
                        alt="Illustrative regional travel photography"
                        fill
                        sizes="50vw"
                      />
                    )}
                  </div>
                  <div className="region-copy">
                    <span
                      className="eyebrow light"
                      data-wire-label="Content label"
                    >
                      Riau, Sumatra
                    </span>
                    <h3 data-wire-label="Destination title">{activeRegion}</h3>
                    <p data-wire-label="Destination description">
                      Malay traditions, distinctive flavors, and landscapes
                      shaped by great rivers. Choose a destination and plan your
                      route.
                    </p>
                    <a
                      data-wire-label="Text link"
                      href={`/destinations?location=${encodeURIComponent(activeRegion)}`}
                    >
                      Explore the region <Icon name="arrow" />
                    </a>
                  </div>
                </div>
                <div className="map-panel">
                  <div className="map-watermark" data-wire-label="Map graphic">
                    RIAU
                  </div>
                  <svg
                    className="map-route"
                    viewBox="0 0 420 520"
                    aria-hidden="true"
                  >
                    <path d="M326 54c-17 51-49 75-66 115-20 47-13 79-55 111-50 38-40 81-88 115-28 20-43 43-58 74" />
                  </svg>
                  {regions.map((region) => (
                    <button
                      className={`map-point ${
                        activeRegion === region.name ? "active" : ""
                      }`}
                      data-wire-label="Map marker"
                      key={region.name}
                      onClick={() => setActiveRegion(region.name)}
                      style={{ left: `${region.x}%`, top: `${region.y}%` }}
                    >
                      <span />
                      {region.name}
                    </button>
                  ))}
                  <span
                    className="map-caption"
                    data-wire-label="Map instruction"
                  >
                    Select a region to explore
                  </span>
                </div>
              </div>
            </section>

            <section className="stories section-pad" id="stories">
              <div className="story-image">
                <div className="image-fill">
                  {photos.mosque && (
                    <Image
                      src={photos.mosque}
                      alt="Illustrative Riau travel photography"
                      fill
                      sizes={device === "mobile"
                        ? "(max-width: 620px) 100vw, 430px"
                        : "(max-width: 620px) 100vw, (max-width: 900px) 86vw, (max-width: 1500px) 44vw, 660px"}
                    />
                  )}
                </div>
              </div>
              <div className="story-copy">
                <span className="eyebrow" data-wire-label="Article label">
                  City notes · Pekanbaru
                </span>
                <h2 data-wire-label="Article title">
                  A city shaped by
                  <br />
                  <em>Malay spirit</em>
                </h2>
                <p data-wire-label="Article summary">
                  Follow the city from the soaring An-Nur Grand Mosque to
                  bustling markets, coffee shops, and kitchens rich with Riau
                  flavor.
                </p>
                <a
                  className="button dark"
                  data-wire-label="Secondary button"
                  href="/destinations/an-nur"
                >
                  Read the story <Icon name="arrow" />
                </a>
              </div>
            </section>
          </>
        )}
        <footer>
          <div data-wire-label="Brand logo">
            <Logo />
          </div>
          <p data-wire-label="Footer tagline">Selamat datang di Riau.</p>
          <a href="/admin">Admin workspace</a>
          <a href="/manage">Destination managers</a>
          <a data-wire-label="Back to top link" href="#top">
            Back to top ↑
          </a>
        </footer>
      </div>
    </main>
  )
}

export default App

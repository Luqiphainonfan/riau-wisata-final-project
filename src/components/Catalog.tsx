"use client"

import { useEffect, useRef, useState } from "react"
import { Card } from "./DestinationViews"
import { destinationView, type Destination } from "@/lib/destinations"
import type {
  Category,
  Region,
  Destination as DestinationDocument,
} from "@/payload-types"

type Props = {
  records: Destination[]
  total: number
  totalPages: number
  regions: Region[]
  categories: Category[]
}
export default function Catalog({
  records,
  total,
  totalPages,
  regions,
  categories,
}: Props) {
  const [search, setSearch] = useState("")
  const [region, setRegion] = useState("")
  const [category, setCategory] = useState("")
  const [page, setPage] = useState(1)
  const [ready, setReady] = useState(false)
  const [result, setResult] = useState({ records, total, totalPages })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [retry, setRetry] = useState(0)
  const initial = useRef(true)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    setSearch(params.get("q") || "")
    const requestedPage = Number(params.get("page") || 1)
    setPage(
      Number.isSafeInteger(requestedPage) && requestedPage > 0
        ? requestedPage
        : 1,
    )
    // Only accept ids that exist in the backend-provided options. An unknown
    // or malformed id would otherwise reach the API (HTTP 500 for non-numeric
    // ids) or filter to nothing while the dropdown still reads "all".
    const location = params.get("location")
    const regionParam = params.get("region")
    const categoryParam = params.get("category")
    const validRegion =
      regions.find((r) => String(r.id) === regionParam) ??
      regions.find((r) => r.name === location)
    const validCategory = categories.find((c) => String(c.id) === categoryParam)
    setRegion(validRegion ? String(validRegion.id) : "")
    setCategory(validCategory ? String(validCategory.id) : "")
    if (
      (regionParam && !regions.some((r) => String(r.id) === regionParam)) ||
      (categoryParam && !validCategory)
    ) {
      if (!validRegion || String(validRegion.id) !== regionParam)
        params.delete("region")
      if (!validCategory) params.delete("category")
      params.delete("location")
      window.history.replaceState(
        null,
        "",
        `/destinations${params.size ? `?${params}` : ""}`,
      )
    }
    setReady(true)
  }, [regions, categories])
  useEffect(() => {
    if (!ready) return
    if (initial.current && !search && !region && !category && page === 1) {
      initial.current = false
      return
    }
    initial.current = false
    const controller = new AbortController()
    setLoading(true)
    setError("")
    const timeout = setTimeout(async () => {
      try {
        const query = new URLSearchParams({
          depth: "2",
          limit: "12",
          sort: "name",
          page: String(page),
        })
        let index = 0
        if (search.trim())
          query.set(`where[and][${index++}][name][contains]`, search.trim())
        if (region) query.set(`where[and][${index++}][region][equals]`, region)
        if (category)
          query.set(`where[and][${index++}][category][equals]`, category)
        const response = await fetch(`/api/destinations?${query}`, {
          signal: controller.signal,
          cache: "no-store",
        })
        if (!response.ok)
          throw new Error("Destinations could not be loaded. Please try again.")
        const data: {
          docs: DestinationDocument[]
          totalDocs: number
          totalPages: number
        } = await response.json()
        // A stale or hand-edited page number beyond the last page: go to the last one.
        if (data.docs.length === 0 && data.totalDocs > 0 && page > data.totalPages) {
          setPage(data.totalPages)
          return
        }
        setResult({
          records: data.docs.map(destinationView),
          total: data.totalDocs,
          totalPages: data.totalPages,
        })
        const params = new URLSearchParams()
        if (search) params.set("q", search)
        if (region) params.set("region", region)
        if (category) params.set("category", category)
        if (page > 1) params.set("page", String(page))
        window.history.replaceState(
          null,
          "",
          `/destinations${params.size ? `?${params}` : ""}`,
        )
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error ? e.message : "Unable to load destinations.",
          )
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 250)
    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [ready, search, region, category, page, retry])

  const reset = () => {
    setSearch("")
    setRegion("")
    setCategory("")
    setPage(1)
  }
  return (
    <section className="sprint-page">
      <div className="catalog-heading">
        <span className="eyebrow" data-wire-label="Section label">
          Places that stay with you
        </span>
        <h1 data-wire-label="Page title">
          Find your kind
          <br />
          of <em>Riau.</em>
        </h1>
        <p data-wire-label="Page description">
          From royal stories to river adventures. Discover a different side of
          Sumatra, one destination at a time.
        </p>
      </div>
      <div className="catalog-filters">
        <label data-wire-label="Destination search">
          Find your next stop
          <input
            type="search"
            placeholder="Search by destination name"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </label>
        <label data-wire-label="Category filter">
          Tourism category
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Semua Kategori</option>
            {categories.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label data-wire-label="Region filter">
          Kabupaten / kota
          <select
            value={region}
            onChange={(e) => {
              setRegion(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Semua Wilayah</option>
            {regions.map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="quiet-button"
          onClick={reset}
          data-wire-label="Reset filters action"
        >
          Reset filters
        </button>
      </div>
      <div className="results-meta" aria-live="polite">
        <span data-wire-label="Results count">
          {loading
            ? "Loading destinations…"
            : `${result.total} destinations to discover`}
        </span>
        <span data-wire-label="Information disclosure">
          Check entry notes · verify visitor information before travelling
        </span>
      </div>
      {error ? (
        <div className="notice error" role="alert">
          {error}{" "}
          <button onClick={() => setRetry((n) => n + 1)}>Try again</button>
        </div>
      ) : (
        <div aria-busy={loading}>
          {result.records.length ? (
            <div className="destination-grid">
              {result.records.map((d) => (
                <Card key={d.id} destination={d} />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h2 data-wire-label="Empty results title">
                No destinations found
              </h2>
              <p data-wire-label="Empty results explanation">
                Try another name or reset the filters to explore all of Riau.
              </p>
              <button
                className="button dark"
                onClick={reset}
                data-wire-label="Reset filters action"
              >
                Show all destinations
              </button>
            </div>
          )}
          {result.totalPages > 1 && (
            <nav aria-label="Catalog pages" className="results-meta">
              <button
                className="quiet-button"
                disabled={page === 1 || loading}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {page} of {result.totalPages}
              </span>
              <button
                className="quiet-button"
                disabled={page >= result.totalPages || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </div>
      )}
    </section>
  )
}

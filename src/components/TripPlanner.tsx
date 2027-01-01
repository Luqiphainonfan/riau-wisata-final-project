"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import {
  BUDGETS, DEFAULT_SETTINGS, INTERESTS, MAX_DAYS, MAX_TRAVELERS, PACES, addStop, allStopIds, dayDate, dayWarnings, emptyItinerary,
  estimateMinutes, formatDate, formatMinutes, generateItinerary, matchedInterests, moveStop, removeStop, setDayCount, setNote,
  shiftStop, slugify, suggestDestinations, summarize, tripTitle, updateSettings, validateSettings,
  type Budget, type Itinerary, type Pace, type PlannerDestination, type SettingErrors, type TripSettings,
} from "@/lib/trip-planner"

const STEPS = ["Trip basics", "Interests", "Destinations", "Budget & pace", "Your itinerary"] as const
const STORAGE_KEY = "wisata-riau-trip-v1"
const PAGE = 12

const localToday = () => new Date().toLocaleDateString("en-CA")
const addDays = (iso: string, n: number) => dayDate(iso, n)

function Photo({ d, sizes }: { d: PlannerDestination; sizes: string }) {
  const [failed, setFailed] = useState(false)
  if (failed || !d.image) return <span className="trip-nophoto">{d.name}</span>
  return <Image src={d.image} alt={`${d.name}, ${d.region}`} width={800} height={600} sizes={sizes} loading="lazy" onError={() => setFailed(true)} />
}

type Props = { destinations: PlannerDestination[]; regions: { slug: string; name: string }[]; categories: string[] }

export default function TripPlanner({ destinations, regions, categories }: Props) {
  const byId = useMemo(() => new Map(destinations.map((d) => [d.id, d])), [destinations])
  const [ready, setReady] = useState(false)
  const [today, setToday] = useState("")
  const [step, setStep] = useState(0)
  const [settings, setSettings] = useState<TripSettings>(DEFAULT_SETTINGS(""))
  const [selected, setSelected] = useState<string[]>([])
  const [itinerary, setItinerary] = useState<Itinerary | null>(null)
  const [view, setView] = useState<"edit" | "preview">("edit")
  const [errors, setErrors] = useState<SettingErrors>({})
  const [notice, setNotice] = useState("")
  const [pdf, setPdf] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" })
  const [addPick, setAddPick] = useState<Record<number, string>>({})
  const top = useRef<HTMLDivElement>(null)

  // Browser-only: today's date and any plan saved on this device (localStorage; no account, no server storage).
  useEffect(() => {
    const t = localToday(); setToday(t)
    let loaded = false
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const saved = JSON.parse(raw)
        const sel = (saved.selected as string[]).filter((id) => byId.has(id))
        const it = saved.itinerary as Itinerary | null
        const valid = it && Array.isArray(it.days) && it.days.every((day) => day.every((s) => byId.has(s.id)))
        setSettings({ ...DEFAULT_SETTINGS(addDays(t, 7)), ...saved.settings }); setSelected(sel)
        if (valid) { setItinerary(it); setStep(Math.min(saved.step ?? 4, 4)) } else setStep(Math.min(saved.step ?? 0, 3))
        loaded = true
      }
    } catch { /* corrupt saved plan: start fresh */ }
    if (!loaded) setSettings(DEFAULT_SETTINGS(addDays(t, 7)))
    setReady(true)
  }, [byId])
  useEffect(() => {
    if (!ready) return
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ settings, selected, itinerary, step })) } catch { /* storage full or blocked: planner still works */ }
  }, [ready, settings, selected, itinerary, step])

  const patch = (p: Partial<TripSettings>) => setSettings((s) => ({ ...s, ...p }))
  const goto = (n: number) => { setStep(n); setNotice(""); requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start", behavior: "smooth" })) }
  const commit = (it: Itinerary) => { setItinerary(it); setSelected(allStopIds(it)); setSettings(it.settings) }

  const next = () => {
    if (step === 0) {
      const e = validateSettings(settings, today); const { name, startDate, days, travelers } = e
      setErrors({ name, startDate, days, travelers }); if (name || startDate || days || travelers) return
    }
    if (step === 2 && !selected.length) { setNotice("Choose at least one destination, or press “Suggest for me”."); return }
    if (step === 3) {
      const e = validateSettings(settings, today); setErrors(e); if (e.customBudget) return
      generate(); return
    }
    goto(step + 1)
  }
  function generate() {
    const chosen = selected.map((id) => byId.get(id)).filter(Boolean) as PlannerDestination[]
    const notes: Record<string, string> = {}
    itinerary?.days.flat().concat(itinerary.unscheduled).forEach((s) => { if (s.note) notes[s.id] = s.note })
    const it = generateItinerary(chosen, settings, notes)
    setItinerary(it); setSelected(allStopIds(it)); setView("edit"); goto(4)
  }
  const startOver = () => {
    if (!confirm("Start over? This clears your itinerary and choices on this device.")) return
    setItinerary(null); setSelected([]); setSettings(DEFAULT_SETTINGS(addDays(today, 7))); setErrors({}); setView("edit"); setPdf({ busy: false, error: "" })
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
    goto(0)
  }

  async function download() {
    if (!itinerary) return
    setPdf({ busy: true, error: "" })
    try {
      const { buildTripPdf } = await import("@/lib/trip-pdf")
      const bytes = await buildTripPdf({ itinerary, destinations, generatedOn: formatDate(today, { day: "numeric", month: "long", year: "numeric" }) })
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }))
      const a = document.createElement("a"); a.href = url; a.download = `Wisata-Riau-${slugify(tripTitle(itinerary.settings))}-${itinerary.settings.startDate}.pdf`
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000)
      setPdf({ busy: false, error: "" })
    } catch (e) {
      setPdf({ busy: false, error: `The PDF could not be created (${e instanceof Error ? e.message : "unknown error"}). Your itinerary is unchanged; please try again.` })
    }
  }

  // ---------- Step 3: destination browser ----------
  const [q, setQ] = useState(""), [cat, setCat] = useState(""), [reg, setReg] = useState(""), [onlyMatch, setOnlyMatch] = useState(false), [shown, setShown] = useState(PAGE)
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return destinations.filter((d) =>
      (!needle || d.name.toLowerCase().includes(needle)) && (!cat || d.category === cat) && (!reg || d.regionSlug === reg) &&
      (!onlyMatch || !settings.interests.length || matchedInterests(d, settings.interests).length > 0))
  }, [destinations, q, cat, reg, onlyMatch, settings.interests])
  useEffect(() => setShown(PAGE), [q, cat, reg, onlyMatch])
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const capacity = settings.days * PACES[settings.pace].perDay

  const startName = (slug: string) => regions.find((r) => r.slug === slug)?.name ?? ""
  const it = itinerary
  const warnings = it ? dayWarnings(it, byId) : []
  const info = it ? summarize(it, byId) : null
  const unplaced = it ? destinations.filter((d) => !allStopIds(it).includes(d.id)) : []

  if (!ready) return <div id="planner" className="trip-loading" aria-busy="true">Loading the planner…</div>

  return (
    <div id="planner" className="trip-planner" ref={top}>
      <ol className="trip-steps" aria-label="Planner steps">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button type="button" className="trip-step" aria-current={i === step ? "step" : undefined} data-done={i < step || (i === 4 && !!it)}
              disabled={i > step && !(i === 4 && it)} onClick={() => goto(i)}>
              <span aria-hidden="true">{i + 1}</span>{label}
            </button>
          </li>
        ))}
      </ol>
      <div className="visually-hidden" role="status" aria-live="polite">{`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`}</div>

      {step === 0 && (
        <section className="trip-panel" aria-labelledby="t-basics">
          <h2 id="t-basics">Trip basics</h2>
          <div className="trip-fields">
            <label>Trip name (optional)
              <input value={settings.name} maxLength={80} placeholder="e.g. Family weekend in Pekanbaru" onChange={(e) => patch({ name: e.target.value })} aria-invalid={!!errors.name} />
              {errors.name && <span className="field-error" role="alert">{errors.name}</span>}
            </label>
            <label>Starting date
              <input type="date" value={settings.startDate} min={today} onChange={(e) => patch({ startDate: e.target.value })} aria-invalid={!!errors.startDate} />
              {errors.startDate && <span className="field-error" role="alert">{errors.startDate}</span>}
            </label>
            <label>Trip duration (days)
              <input type="number" inputMode="numeric" min={1} max={MAX_DAYS} value={Number.isFinite(settings.days) ? settings.days : ""} onChange={(e) => patch({ days: e.target.value === "" ? NaN : Number(e.target.value) })} aria-invalid={!!errors.days} />
              {errors.days && <span className="field-error" role="alert">{errors.days}</span>}
            </label>
            <label>Number of travelers
              <input type="number" inputMode="numeric" min={1} max={MAX_TRAVELERS} value={Number.isFinite(settings.travelers) ? settings.travelers : ""} onChange={(e) => patch({ travelers: e.target.value === "" ? NaN : Number(e.target.value) })} aria-invalid={!!errors.travelers} />
              {errors.travelers && <span className="field-error" role="alert">{errors.travelers}</span>}
            </label>
            <label>Starting city or regency
              <select value={settings.startRegion} onChange={(e) => patch({ startRegion: e.target.value })}>
                <option value="">I am not sure yet</option>
                {regions.map((r) => <option key={r.slug} value={r.slug}>{r.name}{r.slug === "pekanbaru" ? " (main airport)" : ""}</option>)}
              </select>
            </label>
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="trip-panel" aria-labelledby="t-interests">
          <h2 id="t-interests">What do you love?</h2>
          <p className="trip-lead">Choose as many as you like. They guide the suggestions and the order of your days.</p>
          <div className="trip-chips" role="group" aria-label="Travel interests">
            {INTERESTS.map((i) => (
              <button key={i.id} type="button" className="trip-chip" aria-pressed={settings.interests.includes(i.id)}
                onClick={() => patch({ interests: settings.interests.includes(i.id) ? settings.interests.filter((x) => x !== i.id) : [...settings.interests, i.id] })}>
                {i.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="trip-panel" aria-labelledby="t-dest">
          <h2 id="t-dest">Choose your destinations</h2>
          <p className="trip-lead">{destinations.length} real places from the Wisata Riau guide. Your {PACES[settings.pace].label.toLowerCase()} pace fits up to {capacity} places in {Number.isFinite(settings.days) ? settings.days : 0} days.</p>
          <div className="trip-filters">
            <label>Search by name<input type="search" value={q} placeholder="Search destinations" onChange={(e) => setQ(e.target.value)} /></label>
            <label>Category<select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>Regency or city<select value={reg} onChange={(e) => setReg(e.target.value)}><option value="">All of Riau</option>{regions.filter((r) => destinations.some((d) => d.regionSlug === r.slug)).map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}</select></label>
            <label className="trip-check"><input type="checkbox" checked={onlyMatch} onChange={(e) => setOnlyMatch(e.target.checked)} disabled={!settings.interests.length} /> Only places matching my interests</label>
          </div>
          <div className="trip-toolbar">
            <span aria-live="polite" data-testid="selected-count">{selected.length} selected · {filtered.length} shown</span>
            <span>
              <button type="button" className="quiet-button" onClick={() => setSelected(suggestDestinations(destinations, settings, selected))}>Suggest for me</button>
              <button type="button" className="quiet-button" onClick={() => setSelected([])} disabled={!selected.length}>Clear all</button>
            </span>
          </div>
          {selected.length > 0 && (
            <ul className="trip-tray" aria-label="Selected destinations">
              {selected.map((id) => byId.get(id)).filter(Boolean).map((d) => (
                <li key={d!.id}>{d!.name}<button type="button" aria-label={`Remove ${d!.name}`} onClick={() => toggle(d!.id)}>×</button></li>
              ))}
            </ul>
          )}
          {selected.length > capacity && <p className="trip-hint" role="status">You chose more places than your pace and days allow. Extra places will be listed as “Not scheduled yet”; add days or choose a faster pace in the next step.</p>}
          {filtered.length ? (
            <div className="trip-grid">
              {filtered.slice(0, shown).map((d) => {
                const on = selected.includes(d.id); const m = matchedInterests(d, settings.interests)
                return (
                  <article key={d.id} className="trip-card" data-selected={on} data-testid="dest-card">
                    <div className="trip-photo"><Photo d={d} sizes="(max-width: 620px) 100vw, (max-width: 900px) 50vw, 25vw" /></div>
                    <div className="trip-card-copy">
                      <span className="eyebrow">{d.region} · {d.category}</span>
                      <h3>{d.name}</h3>
                      <p>{d.summary}</p>
                      {m.length > 0 && <p className="trip-match">Matches: {m.join(", ")}</p>}
                      <button type="button" className={on ? "trip-pick on" : "trip-pick"} aria-pressed={on} onClick={() => toggle(d.id)}>
                        {on ? "✓ Added, remove" : "+ Add to trip"}<span className="visually-hidden"> {d.name}</span>
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : <div className="empty-state"><h3>No destinations match</h3><button type="button" className="button dark" onClick={() => { setQ(""); setCat(""); setReg(""); setOnlyMatch(false) }}>Reset filters</button></div>}
          {filtered.length > shown && <div className="trip-more"><button type="button" className="button dark" onClick={() => setShown((n) => n + PAGE)}>Show more destinations</button></div>}
        </section>
      )}

      {step === 3 && (
        <section className="trip-panel" aria-labelledby="t-prefs">
          <h2 id="t-prefs">Budget and pace</h2>
          <fieldset className="trip-options"><legend>Budget preference</legend>
            {(Object.keys(BUDGETS) as Budget[]).map((b) => (
              <label key={b} className="trip-option" data-on={settings.budget === b}><input type="radio" name="budget" checked={settings.budget === b} onChange={() => patch({ budget: b })} /><strong>{BUDGETS[b].label}</strong><span>{BUDGETS[b].blurb}</span></label>
            ))}
          </fieldset>
          {settings.budget === "custom" && (
            <label className="trip-custom">Your budget per person (IDR)
              <input type="number" inputMode="numeric" min={1} value={settings.customBudget ?? ""} onChange={(e) => patch({ customBudget: e.target.value === "" ? null : Number(e.target.value) })} aria-invalid={!!errors.customBudget} />
              {errors.customBudget && <span className="field-error" role="alert">{errors.customBudget}</span>}
            </label>
          )}
          <p className="trip-hint">We have no verified ticket, transport or hotel prices, so no costs are estimated. Your budget choice is kept on the itinerary for your reference.</p>
          <fieldset className="trip-options"><legend>Travel pace</legend>
            {(Object.keys(PACES) as Pace[]).map((p) => (
              <label key={p} className="trip-option" data-on={settings.pace === p}><input type="radio" name="pace" checked={settings.pace === p} onChange={() => patch({ pace: p })} /><strong>{PACES[p].label}</strong><span>{PACES[p].blurb}</span></label>
            ))}
          </fieldset>
          <p className="trip-lead">{selected.length} places chosen for {settings.days} days.</p>
        </section>
      )}

      {step === 4 && it && info && (
        <section className="trip-panel" aria-labelledby="t-itin">
          <div className="trip-itin-head">
            <div>
              <span className="eyebrow">{view === "edit" ? "Edit your itinerary" : "Preview"}</span>
              <h2 id="t-itin">{tripTitle(it.settings)}</h2>
              <p className="trip-lead" data-testid="itin-summary">
                {formatDate(it.settings.startDate, { day: "numeric", month: "long", year: "numeric" })} · {it.settings.days} {it.settings.days === 1 ? "day" : "days"} · {it.settings.travelers} {it.settings.travelers === 1 ? "traveler" : "travelers"} · {info.stops} {info.stops === 1 ? "place" : "places"}{info.regions.length ? ` in ${info.regions.join(", ")}` : ""}
              </p>
            </div>
            <div className="trip-actions">
              <button type="button" className="quiet-button" aria-pressed={view === "preview"} onClick={() => setView(view === "edit" ? "preview" : "edit")}>{view === "edit" ? "Preview final itinerary" : "Back to editing"}</button>
              <button type="button" className="button dark" data-testid="download-pdf" onClick={download} disabled={pdf.busy}>{pdf.busy ? "Creating PDF…" : "Download PDF"}</button>
            </div>
          </div>
          {pdf.error && <p className="notice error" role="alert">{pdf.error}</p>}

          {view === "edit" && (
            <div className="trip-settings">
              <label>Trip name<input value={it.settings.name} maxLength={80} onChange={(e) => commit(updateSettings(it, { name: e.target.value }))} /></label>
              <label>Starting date<input type="date" min={today} value={it.settings.startDate} onChange={(e) => e.target.value && commit(updateSettings(it, { startDate: e.target.value }))} /></label>
              <label>Days<input type="number" min={1} max={MAX_DAYS} value={it.settings.days} onChange={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= MAX_DAYS) commit(setDayCount(it, n)) }} /></label>
              <label>Travelers<input type="number" min={1} max={MAX_TRAVELERS} value={it.settings.travelers} onChange={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= MAX_TRAVELERS) commit(updateSettings(it, { travelers: n })) }} /></label>
              <label>Pace<select value={it.settings.pace} onChange={(e) => commit(updateSettings(it, { pace: e.target.value as Pace }))}>{(Object.keys(PACES) as Pace[]).map((p) => <option key={p} value={p}>{PACES[p].label}</option>)}</select></label>
              <label>Start from<select value={it.settings.startRegion} onChange={(e) => commit(updateSettings(it, { startRegion: e.target.value }))}><option value="">Not sure yet</option>{regions.map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}</select></label>
              <button type="button" className="quiet-button" data-testid="regenerate" onClick={() => { if (confirm("Regenerate the itinerary from your places and preferences? Your manual ordering and day changes will be replaced (notes are kept).")) { const chosen = allStopIds(it).map((id) => byId.get(id)).filter(Boolean) as PlannerDestination[]; const notes: Record<string, string> = {}; it.days.flat().concat(it.unscheduled).forEach((s) => { if (s.note) notes[s.id] = s.note }); commit(generateItinerary(chosen, it.settings, notes)); setNotice("Itinerary regenerated.") } }}>Regenerate itinerary</button>
            </div>
          )}
          <p className="trip-hint" role="status" data-testid="trip-notice">{notice || (view === "edit" ? "Reorder with the arrows, move a place to another day, or add notes. Times are estimates and exclude travel." : "This is how your PDF will read. Photos and QR codes appear in the PDF.")}</p>

          <div className="trip-days">
            {it.days.map((stops, di) => (
              <section key={di} className="trip-day" aria-labelledby={`day-${di}`} data-testid="trip-day">
                <header><span>Day {di + 1}</span><h3 id={`day-${di}`}>{formatDate(dayDate(it.settings.startDate, di))}</h3></header>
                {warnings[di].map((w) => <p key={w} className="trip-warning" role="note">Heads-up: {w}</p>)}
                {!stops.length && <p className="trip-empty">An open day. Add a place below, or keep it free for rest.</p>}
                <ol className="trip-stops">
                  {stops.map((st, si) => {
                    const d = byId.get(st.id); if (!d) return null
                    return (
                      <li key={st.id} className="trip-stop" data-testid="trip-stop">
                        <div className="trip-photo small"><Photo d={d} sizes="160px" /></div>
                        <div className="trip-stop-copy">
                          <h4><span>{si + 1}</span>{d.name}</h4>
                          <p className="trip-meta">{d.region} · {d.category} · about {formatMinutes(estimateMinutes(d, it.settings.pace))} (estimate)</p>
                          <p>{d.summary}</p>
                          <p className="trip-meta">{d.address ? `Address: ${d.address}` : "Address: not available in our guide yet"}{d.mapsUrl && <> · <a href={d.mapsUrl} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a></>}</p>
                          {view === "edit" ? (
                            <>
                              <label className="trip-note">Your notes<textarea rows={2} maxLength={300} value={st.note} placeholder="Add a reminder or plan" onChange={(e) => commit({ ...setNote(it, di, si, e.target.value) })} /></label>
                              <div className="trip-controls">
                                <button type="button" onClick={() => commit(shiftStop(it, di, si, -1))} disabled={si === 0} aria-label={`Move ${d.name} up`}>↑ Up</button>
                                <button type="button" onClick={() => commit(shiftStop(it, di, si, 1))} disabled={si === stops.length - 1} aria-label={`Move ${d.name} down`}>↓ Down</button>
                                <label>Move to<select value={di} aria-label={`Move ${d.name} to another day`} onChange={(e) => commit(moveStop(it, { day: di, index: si }, { day: Number(e.target.value) }))}>{it.days.map((_, k) => <option key={k} value={k}>Day {k + 1}</option>)}</select></label>
                                <button type="button" className="danger" onClick={() => commit(removeStop(it, di, si))} aria-label={`Remove ${d.name}`}>Remove</button>
                              </div>
                            </>
                          ) : st.note && <p className="trip-notes-preview"><strong>Notes:</strong> {st.note}</p>}
                        </div>
                      </li>
                    )
                  })}
                </ol>
                {view === "edit" && (
                  <div className="trip-add">
                    <label>Add a place to Day {di + 1}
                      <select value={addPick[di] ?? ""} onChange={(e) => setAddPick({ ...addPick, [di]: e.target.value })}>
                        <option value="">Choose a destination…</option>
                        {regions.map((r) => { const list = unplaced.filter((d) => d.regionSlug === r.slug); return list.length ? <optgroup key={r.slug} label={r.name}>{list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup> : null })}
                      </select>
                    </label>
                    <button type="button" className="button dark" disabled={!addPick[di]} onClick={() => { commit(addStop(it, di, addPick[di])); setAddPick({ ...addPick, [di]: "" }) }}>Add</button>
                  </div>
                )}
              </section>
            ))}
          </div>

          {it.unscheduled.length > 0 && (
            <section className="trip-day trip-unscheduled" aria-labelledby="unsched">
              <header><span>Not scheduled yet</span><h3 id="unsched">{it.unscheduled.length} {it.unscheduled.length === 1 ? "place" : "places"} did not fit</h3></header>
              <p className="trip-empty">Add days, choose a faster pace, or place them on a day yourself.</p>
              <ul className="trip-stops">
                {it.unscheduled.map((st, i) => { const d = byId.get(st.id); if (!d) return null; return (
                  <li key={st.id} className="trip-stop" data-testid="unscheduled-stop">
                    <div className="trip-photo small"><Photo d={d} sizes="160px" /></div>
                    <div className="trip-stop-copy"><h4>{d.name}</h4><p className="trip-meta">{d.region} · {d.category}</p>
                      {view === "edit" && <div className="trip-controls">
                        <label>Schedule on<select value="" aria-label={`Schedule ${d.name} on a day`} onChange={(e) => e.target.value !== "" && commit(moveStop(it, { day: "unscheduled", index: i }, { day: Number(e.target.value) }))}><option value="">Choose a day…</option>{it.days.map((_, k) => <option key={k} value={k}>Day {k + 1}</option>)}</select></label>
                        <button type="button" className="danger" onClick={() => commit(removeStop(it, "unscheduled", i))} aria-label={`Remove ${d.name}`}>Remove</button>
                      </div>}
                    </div>
                  </li>) })}
              </ul>
            </section>
          )}
          <p className="trip-hint">Budget: {BUDGETS[it.settings.budget].label}{it.settings.budget === "custom" && it.settings.customBudget ? ` (IDR ${Math.round(it.settings.customBudget).toLocaleString("en-GB")} per person, your own figure)` : ""}. No prices are estimated. Starting from {startName(it.settings.startRegion) || "an unspecified location"}. Your plan is saved on this device only.</p>
          <div className="trip-actions end">
            <button type="button" className="quiet-button" onClick={startOver}>Start over</button>
            <button type="button" className="button dark" onClick={download} disabled={pdf.busy}>{pdf.busy ? "Creating PDF…" : "Download PDF"}</button>
          </div>
        </section>
      )}

      {step < 4 && (
        <div className="trip-nav">
          {notice && <p className="trip-hint" role="alert">{notice}</p>}
          {step > 0 && <button type="button" className="quiet-button" onClick={() => goto(step - 1)}>← Back</button>}
          <button type="button" className="button dark" data-testid="next" onClick={next}>{step === 3 ? "Create my itinerary" : "Continue"} <span aria-hidden="true">→</span></button>
        </div>
      )}
    </div>
  )
}

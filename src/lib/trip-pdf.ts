// Builds the itinerary PDF entirely in the browser with pdf-lib: no server, no PDF service, no network except
// loading the destination photographs from this site's own media storage.
import type { PDFFont, PDFPage } from "pdf-lib"
import {
  BUDGETS, INTERESTS, PACES, dayDate, dayWarnings, estimateMinutes, formatDate, formatMinutes, summarize, tripTitle,
  type Itinerary, type PlannerDestination,
} from "./trip-planner"

const W = 595.28, H = 841.89, M = 42
const INK = [0.09, 0.13, 0.11] as const, MUTED = [0.4, 0.44, 0.42] as const, ACCENT = [0.89, 0.32, 0.25] as const
const SAND = [0.93, 0.925, 0.89] as const, LINE = [0.84, 0.85, 0.82] as const, DARK = [0.094, 0.129, 0.114] as const

type Rgb = readonly [number, number, number]

async function jpegBytes(url: string, w: number, h: number): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const bmp = await createImageBitmap(await res.blob())
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h
    const ctx = canvas.getContext("2d"); if (!ctx) return null
    const scale = Math.max(w / bmp.width, h / bmp.height) // cover-crop: never stretch
    const dw = bmp.width * scale, dh = bmp.height * scale
    ctx.fillStyle = "#e4e5db"; ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  } catch { return null }
}

export interface PdfInput { itinerary: Itinerary; destinations: PlannerDestination[]; generatedOn: string; interestLabels?: string[] }

export async function buildTripPdf({ itinerary, destinations, generatedOn }: PdfInput): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = await import("pdf-lib")
  const qrcode = (await import("qrcode-generator")).default
  const doc = await PDFDocument.create()
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), ital = await doc.embedFont(StandardFonts.TimesRomanItalic)
  const sets = new Map<PDFFont, Set<number>>([reg, bold, ital].map((f) => [f, new Set(f.getCharacterSet())]))
  const byId = new Map(destinations.map((d) => [d.id, d]))
  const s = itinerary.settings
  const title = tripTitle(s)
  const color = (c: Rgb) => rgb(c[0], c[1], c[2])

  const safe = (t: string, f: PDFFont) => {
    const set = sets.get(f) as Set<number>
    return [...t.normalize("NFC").replace(/[\u2192\u2197\u2193]/g, "->").replace(/\s+/g, (m) => (m.includes("\n") ? "\n" : " "))].map((ch) => (ch === "\n" || set.has(ch.codePointAt(0) as number) ? ch : "?")).join("")
  }
  const wrap = (text: string, f: PDFFont, size: number, maxW: number) => {
    const lines: string[] = []
    for (const para of safe(text, f).split("\n")) {
      let line = ""
      for (const word of para.split(" ")) {
        let w = word
        while (f.widthOfTextAtSize(w, size) > maxW) { // very long tokens (URLs): hard-split so nothing is clipped
          let i = w.length; while (i > 1 && f.widthOfTextAtSize(w.slice(0, i), size) > maxW) i--
          if (line) { lines.push(line); line = "" }
          lines.push(w.slice(0, i)); w = w.slice(i)
        }
        const test = line ? `${line} ${w}` : w
        if (f.widthOfTextAtSize(test, size) <= maxW) line = test; else { lines.push(line); line = w }
      }
      lines.push(line)
    }
    return lines
  }

  let page: PDFPage = doc.addPage([W, H])
  let y = M // distance from the top edge
  const pages: { page: PDFPage; footer: boolean }[] = [{ page, footer: false }]
  const text = (t: string, x: number, top: number, f: PDFFont, size: number, c: Rgb = INK) => page.drawText(safe(t, f).replace(/\n/g, " "), { x, y: H - top - size * 0.8, size, font: f, color: color(c) })
  const rect = (x: number, top: number, w: number, h: number, c: Rgb, border?: Rgb) => page.drawRectangle({ x, y: H - top - h, width: w, height: h, color: color(c), ...(border ? { borderColor: color(border), borderWidth: 0.6 } : {}) })
  const para = (t: string, x: number, top: number, maxW: number, f: PDFFont, size: number, c: Rgb = INK, lead = size * 1.45) => {
    const lines = wrap(t, f, size, maxW); lines.forEach((l, i) => text(l, x, top + i * lead, f, size, c)); return top + lines.length * lead
  }
  const newPage = (footer = true) => { page = doc.addPage([W, H]); pages.push({ page, footer }); y = M; return page }
  const ensure = (h: number, onBreak?: () => void) => { if (y + h > H - 58) { newPage(); onBreak?.() } }
  const link = (x: number, top: number, w: number, h: number, url: string) => {
    const ctx = doc.context
    const ref = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [x, H - top - h, x + w, H - top], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(url) } }))
    const existing = page.node.Annots()
    if (existing) existing.push(ref); else page.node.set(PDFName.of("Annots"), ctx.obj([ref]))
  }
  const qr = (url: string, x: number, top: number, size: number) => {
    const q = qrcode(0, "M"); q.addData(url); q.make(); const n = q.getModuleCount(), cell = size / (n + 2)
    rect(x, top, size, size, [1, 1, 1], LINE)
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) rect(x + (c + 1) * cell, top + (r + 1) * cell, cell + 0.15, cell + 0.15, INK)
  }
  const heading = (t: string, kicker?: string) => {
    if (kicker) { text(kicker.toUpperCase(), M, y, bold, 8, ACCENT); y += 14 }
    text(t, M, y, ital, 26, INK); y += 40
  }

  const placed = itinerary.days.flatMap((d) => d).map((st) => byId.get(st.id)).filter(Boolean) as PlannerDestination[]
  const firstDay = itinerary.days.findIndex((d) => d.length)
  const coverDest = placed[0]
  const info = summarize(itinerary, byId)
  const interests = INTERESTS.filter((i) => s.interests.includes(i.id)).map((i) => i.label)
  const lastDate = dayDate(s.startDate, s.days - 1)
  const dateRange = s.days === 1 ? formatDate(s.startDate) : `${formatDate(s.startDate, { day: "numeric", month: "long" })} - ${formatDate(lastDate, { day: "numeric", month: "long", year: "numeric" })}`

  // ---------- Cover ----------
  rect(0, 0, W, H, DARK)
  const coverImg = coverDest?.image ? await jpegBytes(coverDest.image, 1190, 1000) : null
  if (coverImg) page.drawImage(await doc.embedJpg(coverImg), { x: 0, y: H - 500, width: W, height: 500 })
  else { rect(0, 0, W, 500, [0.2, 0.3, 0.26]); text("Wisata Riau", M, 230, ital, 40, [1, 1, 1]) }
  rect(0, 500, W, 5, ACCENT)
  text("WISATA RIAU  ·  TRAVEL GUIDE", M, 540, bold, 9, [0.97, 0.87, 0.84])
  let top = para(title, M, 565, W - 2 * M, bold, 31, [1, 1, 1], 36)
  top = para(dateRange, M, top + 8, W - 2 * M, reg, 14, [0.92, 0.93, 0.9])
  top = para(`${s.days} ${s.days === 1 ? "day" : "days"}  ·  ${s.travelers} ${s.travelers === 1 ? "traveler" : "travelers"}  ·  ${placed.length} ${placed.length === 1 ? "place" : "places"}`, M, top + 4, W - 2 * M, reg, 11, [0.78, 0.8, 0.77])
  if (interests.length) para(`Interests: ${interests.join(", ")}`, M, top + 14, W - 2 * M, reg, 10, [0.78, 0.8, 0.77])
  text(`Created ${generatedOn}`, M, H - 52, reg, 8, [0.6, 0.63, 0.6])

  // ---------- Overview ----------
  newPage(); heading("Trip overview", "Your plan at a glance")
  const budget = s.budget === "custom" && s.customBudget
    ? `Custom: IDR ${Math.round(s.customBudget).toLocaleString("en-GB")} per person (IDR ${Math.round(s.customBudget * s.travelers).toLocaleString("en-GB")} for ${s.travelers}); your own figure, not an estimate`
    : `${BUDGETS[s.budget].label}`
  const start = s.startRegion ? (destinations.find((d) => d.regionSlug === s.startRegion)?.region ?? s.startRegion) : "Not specified"
  const facts: [string, string][] = [
    ["Dates", dateRange], ["Duration", `${s.days} ${s.days === 1 ? "day" : "days"}`], ["Travelers", String(s.travelers)],
    ["Starting point", start], ["Pace", `${PACES[s.pace].label} (up to ${PACES[s.pace].perDay} places a day)`], ["Budget preference", budget],
    ["Interests", interests.join(", ") || "No specific interests chosen"],
  ]
  for (const [k, v] of facts) {
    const h = Math.max(24, wrap(v, reg, 10.5, W - 2 * M - 130).length * 15 + 9)
    ensure(h); text(k.toUpperCase(), M, y + 3, bold, 7.5, MUTED); para(v, M + 130, y, W - 2 * M - 130, reg, 10.5)
    page.drawLine({ start: { x: M, y: H - y - h + 3 }, end: { x: W - M, y: H - y - h + 3 }, thickness: 0.5, color: color(LINE) }); y += h
  }
  y += 14
  const hrs = formatMinutes(info.minutes)
  const regionsText = info.regions.join(", ")
  const summary = `${placed.length} ${placed.length === 1 ? "place" : "places"} in ${info.regions.length} ${info.regions.length === 1 ? "regency or city" : "regencies and cities"} (${regionsText || "none yet"}) over ${s.days} ${s.days === 1 ? "day" : "days"}${info.freeDays ? `, including ${info.freeDays} open ${info.freeDays === 1 ? "day" : "days"}` : ""}. Time at the places adds up to about ${hrs} (estimate; travel between places is not included).`
  ensure(80); rect(M, y, W - 2 * M, 12 + wrap(summary, reg, 10.5, W - 2 * M - 28).length * 15 + 12, SAND)
  y = para(summary, M + 14, y + 12, W - 2 * M - 28, reg, 10.5) + 22
  text("Selected destinations", M, y, bold, 12); y += 24
  itinerary.days.forEach((stops, di) => stops.forEach((st, si) => {
    const d = byId.get(st.id); if (!d) return
    ensure(20); text(`Day ${di + 1}.${si + 1}`, M, y, bold, 8.5, ACCENT); text(d.name, M + 52, y, reg, 10); text(`${d.region} · ${d.category}`, W - M - reg.widthOfTextAtSize(safe(`${d.region} · ${d.category}`, reg), 8.5), y + 1, reg, 8.5, MUTED); y += 19
  }))

  // ---------- Daily itinerary ----------
  const warnings = dayWarnings(itinerary, byId)
  const IMG_W = 158, IMG_H = 118
  for (let di = 0; di < itinerary.days.length; di++) {
    const stops = itinerary.days[di]
    const dayHeader = (cont: boolean) => {
      rect(M, y, W - 2 * M, 38, DARK)
      text(`DAY ${di + 1}${cont ? " (continued)" : ""}`, M + 14, y + 8, bold, 9, [0.97, 0.87, 0.84])
      text(formatDate(dayDate(s.startDate, di)), M + 14, y + 20, bold, 12, [1, 1, 1]); y += 52
    }
    // Days flow one after another; a new page starts only when the header and a first card would not fit.
    if (di === 0 || y + 52 + (stops.length ? 190 : 80) > H - 58) newPage()
    else y += 6
    dayHeader(false)
    for (const w of warnings[di]) { const bottom = para(`Heads-up: ${w}`, M, y, W - 2 * M, ital, 9.5, [0.6, 0.25, 0.18]); y = bottom + 6 }
    if (!stops.length) {
      rect(M, y, W - 2 * M, 60, SAND); para("An open day. Use it for rest, a market stroll, or add more places in the planner and download again.", M + 14, y + 14, W - 2 * M - 28, ital, 11, MUTED); y += 76; continue
    }
    for (let si = 0; si < stops.length; si++) {
      const d = byId.get(stops[si].id); if (!d) continue
      const textW = W - 2 * M - IMG_W - 18 - 70
      const meta: string[] = []
      meta.push(`Suggested time: about ${formatMinutes(estimateMinutes(d, s.pace))} (estimate, excludes travel)`)
      meta.push(d.address ? `Address: ${d.address}` : "Address: not available in our guide yet")
      meta.push(d.hours || d.fee ? `${d.hours ? `Hours: ${d.hours}` : ""}${d.hours && d.fee ? "   " : ""}${d.fee ? `Entry: ${d.fee}` : ""}` : "Hours and entry fee: not listed; please check locally before you go")
      const sumH = wrap(d.summary, reg, 9.5, textW + 70).length * 13.5
      const metaH = meta.reduce((n, m) => n + wrap(m, reg, 8.5, textW + 70).length * 12, 0)
      const note = stops[si].note.trim()
      const noteH = note ? wrap(note, reg, 9, W - 2 * M - 28).length * 13 + 26 : 0
      const body = 20 + 14 + sumH + 6 + metaH + (d.mapsUrl ? 62 : 0)
      const cardH = Math.max(IMG_H, body) + noteH + 12
      ensure(cardH + 14, () => dayHeader(true))
      const img = d.image ? await jpegBytes(d.image, 632, 472) : null
      if (img) page.drawImage(await doc.embedJpg(img), { x: M, y: H - y - IMG_H, width: IMG_W, height: IMG_H })
      else { rect(M, y, IMG_W, IMG_H, SAND); text("Photo unavailable", M + 36, y + IMG_H / 2 - 4, reg, 8.5, MUTED) }
      const tx = M + IMG_W + 16
      rect(tx, y, 18, 18, ACCENT); text(String(si + 1), tx + (si + 1 > 9 ? 4 : 6), y + 4, bold, 10, [1, 1, 1])
      let ty = para(d.name, tx + 26, y + 2, W - M - tx - 26, bold, 13, INK, 15)
      text(`${d.region}  ·  ${d.category}`, tx, ty + 1, reg, 8.5, MUTED); ty += 18
      ty = para(d.summary, tx, ty, W - M - tx, reg, 9.5, INK, 13.5) + 6
      for (const m of meta) ty = para(m, tx, ty, W - M - tx, reg, 8.5, MUTED, 12)
      if (d.mapsUrl) {
        ty += 8; qr(d.mapsUrl, tx, ty, 50)
        text("Open in Google Maps", tx + 60, ty + 14, bold, 9, ACCENT); link(tx + 60, ty + 12, 110, 13, d.mapsUrl)
        text("Scan the code or tap the link", tx + 60, ty + 28, reg, 8, MUTED)
      }
      y += Math.max(IMG_H, body) + 8
      if (note) { rect(M, y, W - 2 * M, noteH - 6, SAND); text("YOUR NOTES", M + 14, y + 8, bold, 7.5, ACCENT); para(note, M + 14, y + 20, W - 2 * M - 28, reg, 9); y += noteH }
      y += 16
      if (si < stops.length - 1) page.drawLine({ start: { x: M, y: H - y + 8 }, end: { x: W - M, y: H - y + 8 }, thickness: 0.4, color: color(LINE) })
    }
  }

  // ---------- Final information ----------
  if (y > H * 0.5) newPage(); else y += 34 // short last day: let the final information follow on the same page
  heading("Before you go", "Final information")
  const section = (t: string) => { ensure(40); text(t, M, y, bold, 12); y += 22 }
  const bullet = (t: string, c: Rgb = INK) => { const lines = wrap(t, reg, 10, W - 2 * M - 16); ensure(lines.length * 14 + 4); rect(M, y + 4, 3.5, 3.5, ACCENT); y = para(t, M + 14, y, W - 2 * M - 14, reg, 10, c, 14) + 4 }
  section("Your places")
  itinerary.days.forEach((stops, di) => stops.forEach((st) => { const d = byId.get(st.id); if (!d) return; ensure(18); rect(M, y + 1, 9, 9, [1, 1, 1], INK); text(`${d.name}`, M + 18, y, reg, 10); const t = `Day ${di + 1}  ·  ${d.region}`; text(t, W - M - reg.widthOfTextAtSize(safe(t, reg), 8.5), y + 1, reg, 8.5, MUTED); y += 18 }))
  if (itinerary.unscheduled.length) {
    y += 8; section("Not scheduled yet")
    for (const st of itinerary.unscheduled) { const d = byId.get(st.id); if (d) bullet(`${d.name} (${d.region}); add more days or a faster pace to include it.`) }
  }
  y += 10; section("Budget")
  bullet(`Budget preference: ${BUDGETS[s.budget].label}.`)
  if (s.budget === "custom" && s.customBudget) bullet(`Your own budget: IDR ${Math.round(s.customBudget).toLocaleString("en-GB")} per person, IDR ${Math.round(s.customBudget * s.travelers).toLocaleString("en-GB")} for ${s.travelers} ${s.travelers === 1 ? "traveler" : "travelers"}. This is the figure you entered, not a price estimate.`)
  const fees = placed.filter((d) => d.fee)
  if (fees.length) for (const d of fees) bullet(`${d.name}: entry ${d.fee} (as listed in our guide; may have changed)`)
  else bullet("An estimated budget breakdown is not included: our guide has no verified prices for entry, transport or accommodation, and we do not guess them.")
  y += 10; section("Travel notes")
  for (const n of [
    "Times shown are suggested estimates for each place. Travel time between places is not calculated, so leave extra time, especially between different regencies.",
    "Opening hours, entry fees and access can change. Confirm locally before you go, particularly for islands, rivers, forests and festivals.",
    "Only places with a saved address or coordinates have a Google Maps link. Maps need an internet connection; this itinerary does not.",
    "Check the weather and local conditions, carry water and cash, and respect local customs, prayer times and nature rules.",
  ]) bullet(n)
  y += 14; ensure(70)
  rect(M, y, W - 2 * M, 56, SAND)
  para("Disclaimer: this itinerary is a suggested plan generated from the Wisata Riau destination guide and your preferences. Schedules and estimates may change. Wisata Riau is an independent travel guide; verify details before travelling.", M + 14, y + 12, W - 2 * M - 28, ital, 9.5, MUTED)

  // ---------- Page numbers ----------
  const total = pages.length
  pages.forEach((p, i) => {
    if (!p.footer) return
    p.page.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.5, color: color(LINE) })
    p.page.drawText(safe(`Wisata Riau  ·  ${title}`, reg).slice(0, 80), { x: M, y: 26, size: 8, font: reg, color: color(MUTED) })
    const label = `Page ${i + 1} of ${total}`
    p.page.drawText(label, { x: W - M - reg.widthOfTextAtSize(label, 8), y: 26, size: 8, font: reg, color: color(MUTED) })
  })
  doc.setTitle(title); doc.setAuthor("Wisata Riau"); doc.setSubject(`Itinerary ${dateRange}`); doc.setCreator("Wisata Riau trip planner")
  void firstDay
  return doc.save()
}

// One-off helper used for Sprint 5: downloads the verified, openly licensed Wikimedia Commons photographs
// listed below into seed/media and writes seed/photography.json (alt text, credit, licence, source page).
// Each file was checked by eye against the destination it is attached to.
import fs from "node:fs"
import path from "node:path"

const picks = {
  "taman-nasional-zamrud": ["File:Danau Pulau Besar Taman Nasional Zamrud.jpg", "taman-nasional-zamrud-original.jpg", "Aerial view of Lake Pulau Besar, one of the two lakes of Zamrud National Park in Siak."],
  "pacu-jalur-tepian-narosa": ["File:Pacu Jalur culture.jpg", "pacu-jalur-kuantan-original.jpg", "Aerial view of a long Pacu Jalur racing boat on the Kuantan river, the tradition held at Tepian Narosa."],
  "kampar-river": ["File:Kampar River (view from Pangkalan Kerinci Kampar Bridge) - Pelalawan, RI.jpg", "sungai-kampar-original.jpg", "The Kampar River seen from the Pangkalan Kerinci Kampar Bridge in Pelalawan."],
  "klenteng-ing-hok-kiong": ["File:Inhokkiong Temple.JPG", "klenteng-ing-hok-kiong-original.jpg", "Ing Hok Kiong Temple in the centre of Bagansiapiapi."],
  "rupat-island": ["File:Rupat 2.jpg", "pulau-rupat-original.jpg", "Aerial view of Rupat Island off the coast of Bengkalis Regency."],
  "istana-sayap-pelalawan": ["File:Istana Sayap.jpg", "istana-sayap-pelalawan-original.jpg", "The replica of Istana Sayap, the Pelalawan palace, in Pelalawan."],
  "an-nur": ["File:Kite flying in front of Masjid Agung An-Nur.JPG", "masjid-agung-an-nur-original.jpg", "Visitors flying kites on the lawn in front of An-Nur Grand Mosque in Pekanbaru."],
  "tugu-zapin": ["File:Patung Seksi depan Gubernuran - panoramio.jpg", "tugu-zapin-original.jpg", "The Tugu Zapin monument in Pekanbaru."],
  "perpustakaan-soeman-hs": ["File:Relief Perpustakaan Soeman HS.jpg", "perpustakaan-soeman-hs-original.jpg", "Architectural relief model of the Soeman Hs library building, displayed at the library."],
  "alam-mayang": ["File:Patung batu Moai.jpg", "alam-mayang-original.jpg", "Stone Moai-style head statues in the grounds of Alam Mayang, Pekanbaru."],
}
const ua = { "User-Agent": "WisataRiauSprint/1.0 (local research)" }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function json(url) {
  for (let i = 0; i < 6; i++) {
    const t = await (await fetch(url, { headers: ua })).text()
    try { return JSON.parse(t) } catch { await sleep(4000 * (i + 1)) }
  }
  throw new Error("API unavailable: " + url)
}
const out = { photos: [], assignments: {} }
for (const [slug, [title, filename, alt]] of Object.entries(picks)) {
  const j = await json("https://commons.wikimedia.org/w/api.php?" + new URLSearchParams({ action: "query", format: "json", prop: "imageinfo", titles: title, iiprop: "url|extmetadata", iiurlwidth: "1280" }))
  const ii = Object.values(j.query.pages)[0].imageinfo[0]
  const m = ii.extmetadata
  const artist = (m.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim().replace(/\s+/g, " ") || "Unknown"
  const license = m.LicenseShortName.value
  const dest = path.join("seed/media", filename)
  if (!fs.existsSync(dest)) {
    const res = await fetch(ii.thumburl, { headers: ua })
    fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
    await sleep(2500)
  }
  out.photos.push({ filename, alt, credit: `Photo: ${artist}, ${license} (Wikimedia Commons)`, sourceUrl: ii.descriptionurl, license })
  out.assignments[slug] = filename
  console.log(slug, license, artist.slice(0, 40))
}
fs.writeFileSync("seed/photography.json", JSON.stringify(out, null, 2) + "\n")

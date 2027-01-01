// Read-only-source sync from live SQLite (data/wisata-riau.db and
// data/media/) into seed/data.json and seed/media/.
// Never writes to data/wisata-riau.db or data/media/.
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import sharp from "sharp"

const root = process.cwd()
const dataDir = path.resolve(process.env.LOCAL_DATA_DIR || path.join(root, "data"))
const dbPath = path.resolve(process.env.LOCAL_DATABASE_PATH || path.join(dataDir, "wisata-riau.db"))
const liveMediaDir = path.resolve(process.env.LOCAL_MEDIA_DIR || path.join(dataDir, "media"))
const seedDir = path.join(root, "seed")
const seedPath = path.join(seedDir, "data.json")
const seedMediaDir = path.join(seedDir, "media")
const backupsDir = path.join(root, "backups")

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const EXT_TO_FORMAT = {
  ".jpg": "jpeg",
  ".jpeg": "jpeg",
  ".png": "png",
  ".webp": "webp",
}

// Exact 12 destinations audited as differing between live SQLite and
// seed/data.json.
const TARGET_DESTINATIONS = [
  // Group A: metadata enrichments only (image already synced in seed)
  { id: 7, slug: "an-nur", expectedMediaId: null },
  { id: 8, slug: "alam-mayang", expectedMediaId: null },
  { id: 15, slug: "anjung-seni-idrus-tintin", expectedMediaId: null },
  { id: 29, slug: "gelombang-bono", expectedMediaId: null },
  { id: 31, slug: "istana-sayap-pelalawan", expectedMediaId: null },
  { id: 37, slug: "klenteng-ing-hok-kiong", expectedMediaId: null },
  // Group B: metadata enrichments + live-only media IDs 38-43
  { id: 16, slug: "balai-adat-melayu-riau", expectedMediaId: 39 },
  { id: 18, slug: "balai-kerapatan-tinggi-siak", expectedMediaId: 40 },
  { id: 28, slug: "suaka-margasatwa-bukit-baling", expectedMediaId: 42 },
  { id: 35, slug: "kota-bengkalis", expectedMediaId: 41 },
  { id: 38, slug: "bagansiapiapi", expectedMediaId: 38 },
  { id: 41, slug: "air-terjun-guruh-gemurai", expectedMediaId: 43 },
]

const EXPECTED_MEDIA_IDS = [38, 39, 40, 41, 42, 43]

function abortWithError(message) {
  throw new Error(message)
}

function sha256Buffer(buffer) {
  const hash = crypto.createHash("sha256").update(buffer).digest("hex")
  return hash
}

function sha256File(filePath) {
  const buffer = fs.readFileSync(filePath)
  const hash = sha256Buffer(buffer)
  return hash
}

function assertRealDirectory(dirPath, label, { allowMissing = false } = {}) {
  const lstat = fs.lstatSync(dirPath, { throwIfNoEntry: false })
  if (!lstat) {
    if (allowMissing) return
    abortWithError(`${label} directory not found: ${dirPath}`)
  }
  if (lstat.isSymbolicLink()) {
    abortWithError(`${label} directory must not be a symbolic link: ${dirPath}`)
  }
  if (!lstat.isDirectory()) {
    abortWithError(`${label} path is not a directory: ${dirPath}`)
  }
}

function assertRealFile(filePath, label) {
  const lstat = fs.lstatSync(filePath, { throwIfNoEntry: false })
  if (!lstat) {
    abortWithError(`${label} file not found: ${filePath}`)
  }
  if (lstat.isSymbolicLink()) {
    abortWithError(`${label} file must not be a symbolic link: ${filePath}`)
  }
  if (!lstat.isFile()) {
    abortWithError(`${label} path is not a regular file: ${filePath}`)
  }
  return lstat
}

function assertSafeBasename(filename, label) {
  if (typeof filename !== "string" || filename.length === 0) {
    abortWithError(`${label}: filename must be a non-empty string.`)
  }
  if (filename !== filename.trim()) {
    abortWithError(`${label}: filename has leading or trailing whitespace: "${filename}".`)
  }
  if (/[\x00-\x1f\x7f/\\:]/.test(filename)) {
    abortWithError(`${label}: filename contains forbidden path separators, drive chars, or control characters: "${filename}".`)
  }
  if (filename === "." || filename === ".." || filename.includes("..")) {
    abortWithError(`${label}: filename contains traversal sequence: "${filename}".`)
  }
  if (path.basename(filename) !== filename) {
    abortWithError(`${label}: filename is not a plain basename: "${filename}".`)
  }
  const resolvedLive = path.resolve(liveMediaDir, filename)
  const resolvedSeed = path.resolve(seedMediaDir, filename)
  if (!resolvedLive.startsWith(path.resolve(liveMediaDir) + path.sep)) {
    abortWithError(`${label}: resolved live path escapes live media directory: ${resolvedLive}`)
  }
  if (!resolvedSeed.startsWith(path.resolve(seedMediaDir) + path.sep)) {
    abortWithError(`${label}: resolved seed path escapes seed media directory: ${resolvedSeed}`)
  }
}

function normalizeOptionalText(value) {
  const normalized = typeof value === "string" && value.trim().length > 0 ? value : null
  return normalized
}

async function validateSourceImage(filePath, mediaRow) {
  const lstat = assertRealFile(filePath, `Source image (${mediaRow.filename})`)
  if (lstat.size <= 0 || lstat.size > MAX_IMAGE_BYTES) {
    abortWithError(`Source image size out of bounds (${lstat.size} bytes): ${filePath}`)
  }
  if (typeof mediaRow.filesize === "number" && mediaRow.filesize !== lstat.size) {
    abortWithError(`Filesize mismatch for ${filePath}: DB=${mediaRow.filesize}, disk=${lstat.size}`)
  }

  const ext = path.extname(filePath).toLowerCase()
  const expectedFormat = EXT_TO_FORMAT[ext]
  if (!expectedFormat) {
    abortWithError(`Unsupported extension "${ext}" on ${filePath}`)
  }

  const buffer = fs.readFileSync(filePath)
  const image = sharp(buffer, { failOn: "warning", limitInputPixels: 40_000_000 })
  const meta = await image.metadata()
  if (
    meta.format !== expectedFormat ||
    !meta.width ||
    !meta.height ||
    (meta.pages ?? 1) > 1
  ) {
    abortWithError(
      `Invalid or mismatched image metadata (format=${meta.format}, ${meta.width}x${meta.height}, pages=${meta.pages}) for ${filePath}`,
    )
  }
  if (mediaRow.mime_type && `image/${meta.format}` !== mediaRow.mime_type) {
    abortWithError(`MIME mismatch for ${filePath}: DB=${mediaRow.mime_type}, actual=image/${meta.format}`)
  }
  if (typeof mediaRow.width === "number" && mediaRow.width !== meta.width) {
    abortWithError(`Width mismatch for ${filePath}: DB=${mediaRow.width}, actual=${meta.width}`)
  }
  if (typeof mediaRow.height === "number" && mediaRow.height !== meta.height) {
    abortWithError(`Height mismatch for ${filePath}: DB=${mediaRow.height}, actual=${meta.height}`)
  }

  await image.stats()
  const hash = sha256Buffer(buffer)
  return { size: lstat.size, width: meta.width, height: meta.height, hash }
}

function validateDestinationFields(live) {
  if (typeof live.latitude === "number") {
    if (!Number.isFinite(live.latitude) || live.latitude < -90 || live.latitude > 90) {
      abortWithError(`Invalid latitude (${live.latitude}) on destination "${live.slug}".`)
    }
    if (typeof live.longitude !== "number") {
      abortWithError(`Destination "${live.slug}" has latitude without longitude.`)
    }
  }
  if (typeof live.longitude === "number") {
    if (!Number.isFinite(live.longitude) || live.longitude < -180 || live.longitude > 180) {
      abortWithError(`Invalid longitude (${live.longitude}) on destination "${live.slug}".`)
    }
    if (typeof live.latitude !== "number") {
      abortWithError(`Destination "${live.slug}" has longitude without latitude.`)
    }
  }
}

function stageAndPlaceMediaFile(item, state) {
  const nonce = crypto.randomBytes(6).toString("hex")
  const tempName = `.sync-tmp-${process.pid}-${Date.now()}-${nonce}-${item.filename}`
  const tempPath = path.join(seedMediaDir, tempName)

  // Register tempPath only after COPYFILE_EXCL succeeds
  // so cleanup never touches a pre-existing file.
  fs.copyFileSync(item.srcPath, tempPath, fs.constants.COPYFILE_EXCL)
  state.activeTempPaths.add(tempPath)

  const stagedHash = sha256File(tempPath)
  if (stagedHash !== item.sourceHash) {
    abortWithError(`Staged file hash verification failed for ${item.filename}.`)
  }

  // linkSync (CreateHardLinkW / link) atomically fails with EEXIST
  // if destPath already exists; no renameSync fallback is ever used.
  fs.linkSync(tempPath, item.destPath)
  state.linkedByThisRun.add(item.destPath)

  try {
    fs.unlinkSync(tempPath)
    state.activeTempPaths.delete(tempPath)
  } catch (err) {
    state.warnings.push(`Could not unlink temp file ${tempPath}: ${err instanceof Error ? err.message : String(err)}`)
  }

  const destLstat = assertRealFile(item.destPath, `Placed media (${item.filename})`)
  if (destLstat.size !== item.sourceSize) {
    abortWithError(`Placed media size mismatch for ${item.destPath}: expected=${item.sourceSize}, actual=${destLstat.size}`)
  }
  const finalHash = sha256File(item.destPath)
  if (finalHash !== item.sourceHash) {
    abortWithError(`Placed media file hash mismatch for ${item.destPath}.`)
  }
}

const state = {
  phase: "preflight",
  mediaCopied: [],
  mediaSkipped: [],
  mediaPending: [],
  linkedByThisRun: new Set(),
  verifiedDestPaths: new Set(),
  seedBackupPath: null,
  seedJsonUpdated: false,
  activeTempPaths: new Set(),
  warnings: [],
}

try {
  // Phase 1: Complete read-only validation before writing any file.
  assertRealDirectory(dataDir, "Data")
  assertRealDirectory(path.dirname(dbPath), "Database parent")
  assertRealFile(dbPath, "Live SQLite database")
  assertRealDirectory(liveMediaDir, "Live media")
  assertRealDirectory(seedDir, "Seed")
  assertRealFile(seedPath, "Seed JSON")
  assertRealDirectory(seedMediaDir, "Seed media")
  assertRealDirectory(backupsDir, "Backups", { allowMissing: true })

  const seedRaw = fs.readFileSync(seedPath, "utf8")
  const preflightSeedHash = sha256Buffer(Buffer.from(seedRaw, "utf8"))
  const seed = JSON.parse(seedRaw)
  if (!Array.isArray(seed.destinations) || !Array.isArray(seed.media)) {
    abortWithError("seed/data.json does not contain expected destinations[] and media[] arrays.")
  }

  const db = new DatabaseSync(dbPath, { readOnly: true })
  let allLiveDestinations
  let liveTargetDestinations
  let liveMediaRows
  try {
    allLiveDestinations = db
      .prepare("SELECT id, slug FROM destinations ORDER BY id")
      .all()

    liveTargetDestinations = db
      .prepare(
        `SELECT id, slug, name, address, latitude, longitude, hours, fee, image_id
         FROM destinations
         WHERE id IN (${TARGET_DESTINATIONS.map(() => "?").join(", ")})
         ORDER BY id`,
      )
      .all(...TARGET_DESTINATIONS.map((t) => t.id))

    liveMediaRows = db
      .prepare(
        `SELECT id, filename, alt, credit, source_url, mime_type, filesize, width, height
         FROM media
         WHERE id IN (${EXPECTED_MEDIA_IDS.map(() => "?").join(", ")})
         ORDER BY id`,
      )
      .all(...EXPECTED_MEDIA_IDS)
  } finally {
    db.close()
  }

  // Validate complete 1:1 slug-to-ID bijection across all live and seed
  // destinations.
  if (allLiveDestinations.length !== seed.destinations.length) {
    abortWithError(
      `Destination count mismatch: live=${allLiveDestinations.length}, seed/data.json=${seed.destinations.length}.`,
    )
  }

  const liveIdBySlug = new Map()
  for (const row of allLiveDestinations) {
    if (typeof row.id !== "number" || !Number.isInteger(row.id) || typeof row.slug !== "string" || !row.slug) {
      abortWithError(`Invalid live destination row: ${JSON.stringify(row)}`)
    }
    if (liveIdBySlug.has(row.slug)) {
      abortWithError(`Duplicate live destination slug: "${row.slug}".`)
    }
    liveIdBySlug.set(row.slug, row.id)
  }

  const seedDestsBySlug = new Map()
  seed.destinations.forEach((d, index) => {
    if (!d || typeof d.slug !== "string" || !d.slug) {
      abortWithError(`Invalid destination object at seed.destinations[${index}].`)
    }
    if (!liveIdBySlug.has(d.slug)) {
      abortWithError(`Seed destination slug "${d.slug}" does not exist in live SQLite.`)
    }
    if (seedDestsBySlug.has(d.slug)) {
      abortWithError(`Duplicate destination slug "${d.slug}" in seed/data.json.`)
    }
    const liveId = liveIdBySlug.get(d.slug)
    if (d.id !== undefined && d.id !== liveId) {
      abortWithError(`Seed destination "${d.slug}" has id=${d.id}, live DB id=${liveId}.`)
    }
    if (allLiveDestinations[index].slug !== d.slug || allLiveDestinations[index].id !== liveId) {
      abortWithError(
        `Seed destination ordering mismatch at index ${index}: seed="${d.slug}", live="${allLiveDestinations[index].slug}" (id=${allLiveDestinations[index].id}).`,
      )
    }
    seedDestsBySlug.set(d.slug, { doc: d, liveId, index })
  })

  if (liveTargetDestinations.length !== TARGET_DESTINATIONS.length) {
    abortWithError(`Expected ${TARGET_DESTINATIONS.length} target live destinations, got ${liveTargetDestinations.length}.`)
  }
  if (liveMediaRows.length !== EXPECTED_MEDIA_IDS.length) {
    abortWithError(`Expected ${EXPECTED_MEDIA_IDS.length} target live media rows, got ${liveMediaRows.length}.`)
  }

  const liveTargetBySlug = new Map()
  for (const row of liveTargetDestinations) {
    if (liveTargetBySlug.has(row.slug)) abortWithError(`Ambiguous live target slug: ${row.slug}`)
    liveTargetBySlug.set(row.slug, row)
  }

  const referencedMediaIds = new Set()
  for (const target of TARGET_DESTINATIONS) {
    const live = liveTargetBySlug.get(target.slug)
    const mappedId = liveIdBySlug.get(target.slug)
    if (!live || mappedId !== target.id || live.id !== target.id) {
      abortWithError(`Target mismatch: expected id=${target.id}, slug="${target.slug}".`)
    }
    validateDestinationFields(live)

    const seedEntry = seedDestsBySlug.get(target.slug)
    if (!seedEntry || seedEntry.liveId !== target.id) {
      abortWithError(`Seed slug-to-ID mapping failed for "${target.slug}" (expected id=${target.id}).`)
    }

    if (target.expectedMediaId !== null) {
      if (live.image_id !== target.expectedMediaId) {
        abortWithError(`Destination "${target.slug}" has image_id=${live.image_id}, expected ${target.expectedMediaId}.`)
      }
      if (referencedMediaIds.has(target.expectedMediaId)) {
        abortWithError(`Duplicate expectedMediaId ${target.expectedMediaId} in target mapping.`)
      }
      referencedMediaIds.add(target.expectedMediaId)
    }
  }

  if (referencedMediaIds.size !== EXPECTED_MEDIA_IDS.length) {
    abortWithError("Target destination media mapping does not cover all expected media IDs 1:1.")
  }

  const liveMediaById = new Map()
  const seenMediaFilenames = new Set()
  const seenSeedDestPaths = new Set()

  for (const m of liveMediaRows) {
    if (typeof m.id !== "number" || !Number.isInteger(m.id)) {
      abortWithError(`Invalid numeric media id: ${m.id}`)
    }
    if (liveMediaById.has(m.id)) abortWithError(`Ambiguous live media id: ${m.id}`)
    assertSafeBasename(m.filename, `Live media id=${m.id}`)

    const alt = normalizeOptionalText(m.alt)
    if (!alt) abortWithError(`Live media id=${m.id} (${m.filename}) is missing required alt text.`)

    const lowerFilename = m.filename.toLowerCase()
    if (seenMediaFilenames.has(lowerFilename)) {
      abortWithError(`Duplicate media filename (case-insensitive): "${m.filename}".`)
    }
    seenMediaFilenames.add(lowerFilename)

    const destPath = path.join(seedMediaDir, m.filename)
    const normalizedDestKey = path.normalize(destPath).toLowerCase()
    if (seenSeedDestPaths.has(normalizedDestKey)) {
      abortWithError(`Two media records map to the same destination path: ${destPath}`)
    }
    seenSeedDestPaths.add(normalizedDestKey)

    liveMediaById.set(m.id, m)
  }

  for (const expectedId of EXPECTED_MEDIA_IDS) {
    if (!liveMediaById.has(expectedId)) {
      abortWithError(`Missing expected media record id=${expectedId}.`)
    }
  }

  // Validate all 6 source images, existing seed/media targets via
  // lstatSync, and seed.media[] metadata before writing anything.
  const mediaCopyPlan = []
  const seedMediaAdditions = []

  for (const mediaId of EXPECTED_MEDIA_IDS) {
    const m = liveMediaById.get(mediaId)
    const srcPath = path.join(liveMediaDir, m.filename)
    const destPath = path.join(seedMediaDir, m.filename)

    const validated = await validateSourceImage(srcPath, m)

    const destLstat = fs.lstatSync(destPath, { throwIfNoEntry: false })
    if (destLstat) {
      if (destLstat.isSymbolicLink()) {
        abortWithError(`Refusing to touch or overwrite symbolic link in seed/media: ${destPath}`)
      }
      if (!destLstat.isFile()) {
        abortWithError(`Existing target in seed/media is not a regular file: ${destPath}`)
      }
      const existingHash = sha256File(destPath)
      if (existingHash !== validated.hash) {
        abortWithError(`Refusing to overwrite ${destPath}: existing file has different SHA-256 contents.`)
      }
      mediaCopyPlan.push({
        id: m.id,
        filename: m.filename,
        action: "skip-identical",
        srcPath,
        destPath,
        sourceHash: validated.hash,
        sourceSize: validated.size,
      })
    } else {
      mediaCopyPlan.push({
        id: m.id,
        filename: m.filename,
        action: "copy",
        srcPath,
        destPath,
        sourceHash: validated.hash,
        sourceSize: validated.size,
      })
      state.mediaPending.push(m.filename)
    }

    const desiredEntry = {
      filename: m.filename,
      alt: m.alt,
      ...(normalizeOptionalText(m.credit) ? { credit: m.credit } : {}),
      ...(normalizeOptionalText(m.source_url) ? { sourceUrl: m.source_url } : {}),
    }

    const existingEntries = seed.media.filter((entry) => entry.filename === m.filename)
    if (existingEntries.length > 1) {
      abortWithError(`Ambiguous duplicate entries in seed/data.json media[] for "${m.filename}".`)
    }
    if (existingEntries.length === 1) {
      const cur = existingEntries[0]
      if (
        (cur.alt ?? null) !== (desiredEntry.alt ?? null) ||
        (cur.credit ?? null) !== (desiredEntry.credit ?? null) ||
        (cur.sourceUrl ?? null) !== (desiredEntry.sourceUrl ?? null)
      ) {
        abortWithError(`Metadata conflict in seed/data.json media[] for existing "${m.filename}".`)
      }
    } else {
      const stem = m.filename.replace(/\.[^.]+$/, "")
      const stemConflict = seed.media.find((entry) => {
        assertSafeBasename(entry.filename, "Existing seed media entry")
        const otherStem = entry.filename.replace(/\.[^.]+$/, "")
        return otherStem.includes(stem) || stem.includes(otherStem)
      })
      if (stemConflict) {
        abortWithError(
          `Filename stem "${stem}" conflicts with existing seed media "${stemConflict.filename}" under seed-local.ts contains lookup.`,
        )
      }
      seedMediaAdditions.push(desiredEntry)
    }
  }

  // Apply surgical updates in memory and validate serialized JSON
  // before writing anything.
  let updatedDestCount = 0
  for (const target of TARGET_DESTINATIONS) {
    const live = liveTargetBySlug.get(target.slug)
    const seedDest = seedDestsBySlug.get(target.slug).doc
    const updates = {}

    for (const field of ["address", "latitude", "longitude", "hours", "fee"]) {
      const val = live[field]
      if (val !== null && val !== undefined && val !== "" && seedDest[field] !== val) {
        updates[field] = val
      }
    }

    if (target.expectedMediaId !== null) {
      const mediaRow = liveMediaById.get(target.expectedMediaId)
      if (seedDest.image !== mediaRow.filename) {
        updates.image = mediaRow.filename
      }
    }

    if (Object.keys(updates).length > 0) {
      Object.assign(seedDest, updates)
      updatedDestCount++
    }
  }

  if (seedMediaAdditions.length > 0) {
    seed.media.push(...seedMediaAdditions)
  }

  const nextSeedRaw = JSON.stringify(seed, null, 2) + "\n"
  const reparsed = JSON.parse(nextSeedRaw)
  if (reparsed.destinations.length !== seed.destinations.length || reparsed.media.length !== seed.media.length) {
    abortWithError("Serialized seed/data.json failed round-trip structural verification.")
  }

  // Phase 2: Copy media files first (exclusive hard-link placement).
  state.phase = "media"
  for (const item of mediaCopyPlan) {
    if (item.action === "skip-identical") {
      state.mediaSkipped.push(item.filename)
      continue
    }
    stageAndPlaceMediaFile(item, state)
    state.verifiedDestPaths.add(item.destPath)
    state.mediaCopied.push(item.filename)
    state.mediaPending = state.mediaPending.filter((name) => name !== item.filename)
  }

  // Phase 3: Back up seed/data.json, re-verify original hash,
  // then replace.
  if (nextSeedRaw !== seedRaw) {
    state.phase = "backup"
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const nonce = crypto.randomBytes(4).toString("hex")
    const backupPath = path.join(backupsDir, `seed-data-${stamp}-${nonce}.json`)

    fs.mkdirSync(backupsDir, { recursive: true })
    assertRealDirectory(backupsDir, "Backups")
    fs.copyFileSync(seedPath, backupPath, fs.constants.COPYFILE_EXCL)
    state.seedBackupPath = backupPath
    if (sha256File(backupPath) !== preflightSeedHash) {
      abortWithError(`Backup verification failed for ${backupPath}.`)
    }

    state.phase = "seed-write"
    const tempSeedPath = path.join(seedDir, `.data.json.tmp-${process.pid}-${stamp}-${nonce}`)
    // Register tempSeedPath only after "wx" creation succeeds.
    fs.writeFileSync(tempSeedPath, nextSeedRaw, { encoding: "utf8", flag: "wx" })
    state.activeTempPaths.add(tempSeedPath)

    const expectedNewHash = sha256Buffer(Buffer.from(nextSeedRaw, "utf8"))
    if (sha256File(tempSeedPath) !== expectedNewHash) {
      abortWithError("Staged seed/data.json temp file failed hash verification.")
    }

    // Re-check original seed/data.json type and hash before replacement.
    assertRealFile(seedPath, "Seed JSON")
    const currentSeedHash = sha256File(seedPath)
    if (currentSeedHash !== preflightSeedHash) {
      abortWithError(
        `seed/data.json changed externally after preflight (expected=${preflightSeedHash}, current=${currentSeedHash}). Aborting before replacement.`,
      )
    }

    fs.renameSync(tempSeedPath, seedPath)
    state.activeTempPaths.delete(tempSeedPath)
    state.seedJsonUpdated = true
  }

  state.phase = "done"
  console.log(
    `[sync-live-to-seed] Media sync complete: ${state.mediaCopied.length} copied, ${state.mediaSkipped.length} already identical.`,
  )
  if (state.seedJsonUpdated) {
    console.log(`[sync-live-to-seed] Backup of seed/data.json written to: ${state.seedBackupPath}`)
    console.log(
      `[sync-live-to-seed] Updated seed/data.json (${updatedDestCount} destination(s), ${seedMediaAdditions.length} media entry/entries added).`,
    )
  } else {
    console.log("[sync-live-to-seed] seed/data.json is already up to date; no JSON write needed.")
  }
  if (state.warnings.length > 0) {
    console.warn("[sync-live-to-seed] Warnings:\n - " + state.warnings.join("\n - "))
  }
} catch (error) {
  const cleanedTempFiles = []
  const uncleanedTempFiles = []
  for (const tempPath of state.activeTempPaths) {
    try {
      const lstat = fs.lstatSync(tempPath, { throwIfNoEntry: false })
      if (lstat && lstat.isFile() && !lstat.isSymbolicLink()) {
        fs.unlinkSync(tempPath)
        cleanedTempFiles.push(tempPath)
      }
    } catch {
      uncleanedTempFiles.push(tempPath)
    }
  }
  const linkedButUnverified = [...state.linkedByThisRun].filter((p) => !state.verifiedDestPaths.has(p))
  console.error(`[sync-live-to-seed] FAILED during phase "${state.phase}": ${error instanceof Error ? error.message : String(error)}`)
  console.error(
    JSON.stringify(
      {
        completed: {
          mediaCopiedAndVerified: state.mediaCopied,
          mediaSkippedPreExisting: state.mediaSkipped,
          seedBackupCreated: state.seedBackupPath,
          seedJsonUpdated: state.seedJsonUpdated,
        },
        partialOrUnverified: {
          mediaLinkedButUnverified: linkedButUnverified,
        },
        notCompleted: {
          mediaPending: state.mediaPending,
          seedJsonUpdated: !state.seedJsonUpdated,
        },
        cleanedTempFiles,
        uncleanedTempFiles,
        warnings: state.warnings,
      },
      null,
      2,
    ),
  )
  process.exit(1)
}

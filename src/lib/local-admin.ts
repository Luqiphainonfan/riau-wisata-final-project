import type { Payload } from "payload"

export type LocalAdminResult =
  | { status: "created" | "verified"; email: string }
  | { status: "password-differs" | "skipped"; email: string; reason: string }

// Local development defaults. They apply ONLY when WISATA_LOCAL_MODE=true and can be overridden with
// LOCAL_ADMIN_EMAIL / LOCAL_ADMIN_PASSWORD. Nothing here is ever imported by browser code.
const DEFAULT_EMAIL = "admin@wisata-riau.local"
const DEFAULT_PASSWORD = "Riau12345!"

export function localAdminCredentials() {
  return {
    email: (process.env.LOCAL_ADMIN_EMAIL || DEFAULT_EMAIL).trim().toLowerCase(),
    password: process.env.LOCAL_ADMIN_PASSWORD || DEFAULT_PASSWORD,
    emailIsExplicit: Boolean(process.env.LOCAL_ADMIN_EMAIL),
  }
}

/**
 * Idempotent: creates the local development administrator when it is needed, never overwrites an existing
 * password and never creates duplicates. "Needed" means no administrator exists yet, or LOCAL_ADMIN_EMAIL
 * explicitly names an account that is missing (so an existing team's accounts never gain a default-password
 * sibling by surprise). Only runs in explicit local mode.
 */
export async function ensureLocalAdmin(payload: Payload): Promise<LocalAdminResult> {
  const { email, password, emailIsExplicit } = localAdminCredentials()
  if (process.env.WISATA_LOCAL_MODE !== "true" || process.env.LOCAL_ADMIN_AUTOCREATE === "false")
    return { status: "skipped", email, reason: "local admin provisioning is disabled" }
  if (password.length < 8)
    return { status: "skipped", email, reason: "LOCAL_ADMIN_PASSWORD must have at least 8 characters" }

  const existing = await payload.find({ collection: "admins", where: { email: { equals: email } }, limit: 1, depth: 0, overrideAccess: true })
  if (!existing.docs[0]) {
    const total = (await payload.count({ collection: "admins", overrideAccess: true })).totalDocs
    if (total > 0 && !emailIsExplicit)
      return { status: "skipped", email, reason: "other administrators already exist" }
    await payload.create({ collection: "admins", data: { email, password } as never, overrideAccess: true })
    return { status: "created", email }
  }
  try {
    await payload.login({ collection: "admins", data: { email, password } })
    return { status: "verified", email }
  } catch {
    return { status: "password-differs", email, reason: "the account exists with a different password (left unchanged)" }
  }
}

// ---- Demo destination administrator (local development only) -------------------------------------------------
// A real `destination-admins` account in the local SQLite database (Payload email/password auth, hashed password),
// assigned to one existing destination. Provisioned only when WISATA_LOCAL_MODE=true, never overwrites an
// existing account (or its password), never duplicates, and can be disabled with LOCAL_DEMO_MANAGER=false.
export function demoManagerCredentials() {
  return {
    name: process.env.LOCAL_DEMO_MANAGER_NAME || "Demo Destination Manager",
    email: (process.env.LOCAL_DEMO_MANAGER_EMAIL || "manager.muara@wisatariau.local").trim().toLowerCase(),
    password: process.env.LOCAL_DEMO_MANAGER_PASSWORD || "RiauManager123!",
    destinationSlug: process.env.LOCAL_DEMO_MANAGER_DESTINATION || "candi-muara-takus",
  }
}

export type DemoManagerResult = { status: "created" | "exists" | "skipped"; email: string; reason?: string }

export async function ensureDemoDestinationAdmin(payload: Payload): Promise<DemoManagerResult> {
  const { name, email, password, destinationSlug } = demoManagerCredentials()
  if (process.env.WISATA_LOCAL_MODE !== "true" || process.env.LOCAL_DEMO_MANAGER === "false")
    return { status: "skipped", email, reason: "demo manager provisioning is disabled" }
  if (password.length < 8) return { status: "skipped", email, reason: "LOCAL_DEMO_MANAGER_PASSWORD must have at least 8 characters" }
  const existing = await payload.find({ collection: "destination-admins", where: { email: { equals: email } }, limit: 1, depth: 0, overrideAccess: true })
  if (existing.docs[0]) return { status: "exists", email }
  const destination = await payload.find({ collection: "destinations", where: { slug: { equals: destinationSlug } }, limit: 1, depth: 0, overrideAccess: true })
  if (!destination.docs[0]) return { status: "skipped", email, reason: `destination "${destinationSlug}" does not exist yet` }
  await payload.create({
    collection: "destination-admins",
    data: { name, email, password, status: "active", assignedDestinations: [destination.docs[0].id] },
    overrideAccess: true,
  })
  return { status: "created", email }
}

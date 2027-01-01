// Runs once when the Next.js server starts. In explicit local mode it guarantees that a development
// administrator exists, so Payload never shows its "create first user" screen and /admin opens the login page.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.WISATA_LOCAL_MODE !== "true") return
  try {
    const [{ getPayload }, { default: config }, { ensureLocalAdmin, ensureDemoDestinationAdmin }] = await Promise.all([
      import("payload"),
      import("@payload-config"),
      import("@/lib/local-admin"),
    ])
    const payload = await getPayload({ config })
    const result = await ensureLocalAdmin(payload)
    console.log(`[local] admin account ${result.email}: ${result.status}${"reason" in result ? ` (${result.reason})` : ""}`)
    const demo = await ensureDemoDestinationAdmin(payload)
    console.log(`[local] demo destination manager ${demo.email}: ${demo.status}${demo.reason ? ` (${demo.reason})` : ""}`)
  } catch (error) {
    console.error("[local] Could not provision the local admin account. Run: pnpm local:init", error instanceof Error ? error.message : error)
  }
}

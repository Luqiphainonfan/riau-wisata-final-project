// Windows-safe launcher for local/offline mode. Usage: node scripts/local.mjs <dev|build|start|payload|seed|admin|reset> [args]
import { spawn } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const require = createRequire(import.meta.url)
const [command, ...rest] = process.argv.slice(2)
const port = process.env.PORT || "3000"
const env = {
  ...process.env,
  WISATA_LOCAL_MODE: "true",
  NODE_OPTIONS: [process.env.NODE_OPTIONS, "--no-deprecation"].filter(Boolean).join(" "),
  NEXT_TELEMETRY_DISABLED: "1",
}

// PAYLOAD_SECRET only signs login cookies. Use, in order: the environment, a value in .env.local/.env,
// or a random one generated once and kept beside the data (data/.local-secret) so it travels with the folder.
function resolveSecret() {
  if (process.env.PAYLOAD_SECRET && process.env.PAYLOAD_SECRET.length >= 16) return undefined
  for (const file of [".env.local", ".env"]) {
    try {
      const line = fs.readFileSync(file, "utf8").split(/\r?\n/).find((l) => /^\s*PAYLOAD_SECRET\s*=/.test(l))
      const value = line?.split("=").slice(1).join("=").trim().replace(/^["']|["']$/g, "")
      if (value && value.length >= 16) return undefined
    } catch {}
  }
  const dataDir = path.resolve(process.env.LOCAL_DATA_DIR || "data")
  const file = path.join(dataDir, ".local-secret")
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 })
  }
  return fs.readFileSync(file, "utf8").trim()
}
const generatedSecret = ["dev", "build", "start", "seed", "admin", "init", "payload"].includes(command) ? resolveSecret() : undefined
if (generatedSecret) env.PAYLOAD_SECRET = generatedSecret
const next = require.resolve("next/dist/bin/next")
const payload = path.resolve("node_modules/payload/bin.js")

const jobs = {
  dev: [next, "dev", "--port", port, "--hostname", "localhost", ...rest],
  build: [next, "build", ...rest],
  start: [next, "start", "--port", port, "--hostname", "localhost", ...rest],
  payload: [payload, ...rest],
  seed: [payload, "run", "scripts/seed-local.ts", ...rest],
  admin: [payload, "run", "scripts/create-local-admin.ts", ...rest],
  init: [payload, "run", "scripts/local-init.ts", ...rest],
  reset: [path.resolve("scripts/reset-local.mjs"), ...rest],
}
const args = jobs[command]
if (!args) {
  console.error(`Unknown command "${command ?? ""}". Use: ${Object.keys(jobs).join(", ")}`)
  process.exit(2)
}
if (command === "build" || command === "start") env.NODE_ENV = "production"
else if (command === "dev") env.NODE_ENV = "development"
const run = () => {
  const child = spawn(process.execPath, args, { stdio: "inherit", env })
  child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)))
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal))
}
// dev/start first run the idempotent local init (schema, seed, media, admin) so the app is ready on open.
if ((command === "dev" || command === "start") && process.env.LOCAL_SKIP_INIT !== "true") {
  const initEnv = { ...env, NODE_ENV: "development" }
  const init = spawn(process.execPath, [payload, "run", "scripts/local-init.ts"], { stdio: "inherit", env: initEnv })
  init.on("exit", (code) => {
    if (code !== 0) {
      console.error("Local initialisation failed (see messages above). Fix it, or run: pnpm local:init")
      process.exit(code ?? 1)
    }
    run()
  })
} else run()

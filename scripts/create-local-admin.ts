// Creates a local-mode administrator with Payload's built-in email/password strategy. Never overwrites an existing admin.
import readline from "node:readline/promises"
import { getPayload } from "payload"
import config from "../src/payload.config"

if (process.env.WISATA_LOCAL_MODE !== "true") {
  throw new Error("Refusing to run outside local mode. Run via: pnpm local:admin")
}
// Reads a line without echoing it (falls back to a visible prompt when stdin is not a terminal).
function askHidden(prompt: string): Promise<string> {
  const input = process.stdin
  if (!input.isTTY) {
    const rl = readline.createInterface({ input, output: process.stdout })
    return rl.question(prompt).finally(() => rl.close())
  }
  return new Promise((resolve) => {
    process.stdout.write(prompt)
    let value = ""
    input.setRawMode(true)
    input.resume()
    input.setEncoding("utf8")
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          input.setRawMode(false)
          input.pause()
          input.removeListener("data", onData)
          process.stdout.write("\n")
          return resolve(value)
        }
        if (ch === "\u0003") process.exit(130)
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1)
        else value += ch
      }
    }
    input.on("data", onData)
  })
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const email = (process.env.LOCAL_ADMIN_EMAIL || (await rl.question("Admin email: "))).trim()
rl.close()
let password = process.env.LOCAL_ADMIN_PASSWORD
if (!password) {
  password = await askHidden("Admin password (min 8 characters, hidden): ")
  if (password !== (await askHidden("Repeat password: "))) throw new Error("The two passwords do not match. Nothing was created.")
}
if (!email || password.length < 8) throw new Error("Provide an email and a password of at least 8 characters.")

const payload = await getPayload({ config })
const existing = await payload.find({ collection: "admins", where: { email: { equals: email } }, limit: 1, depth: 0, overrideAccess: true })
if (existing.docs[0]) {
  console.log(`An admin with ${email} already exists. Nothing changed.`)
} else {
  await payload.create({ collection: "admins", data: { email, password } as never, overrideAccess: true })
  console.log(`Admin ${email} created. Log in at /admin.`)
}
process.exit(0)

// Moves the local database and uploads aside (never deletes). Run: pnpm local:reset -- --yes
import fs from "node:fs"
import path from "node:path"
import readline from "node:readline/promises"

const dataDir = path.resolve(process.env.LOCAL_DATA_DIR || "data")
if (!fs.existsSync(dataDir)) {
  console.log(`Nothing to reset: ${dataDir} does not exist.`)
  process.exit(0)
}
console.log(`WARNING: this moves ${dataDir} (database + uploaded images) to a timestamped backup folder.`)
console.log("Stop the dev server first. Nothing is deleted; copy the backup back to undo.")
let ok = process.argv.includes("--yes")
if (!ok) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  ok = (await rl.question('Type "reset" to continue: ')).trim() === "reset"
  rl.close()
}
if (!ok) {
  console.log("Cancelled. Nothing changed.")
  process.exit(1)
}
const target = `${dataDir}-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`
fs.renameSync(dataDir, target)
console.log(`Moved to ${target}. Run "pnpm local:seed" to rebuild the demonstration data.`)

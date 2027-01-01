// Backup, restore and package. Usage:
//   node scripts/data-tools.mjs backup
//   node scripts/data-tools.mjs restore <backup-folder> [--yes]
//   node scripts/data-tools.mjs package [--no-data] [--out <folder>]
// Nothing is ever deleted: restore moves the current data aside, package writes a new folder.
import fs from "node:fs"
import path from "node:path"

const [command, ...args] = process.argv.slice(2)
const dataDir = path.resolve(process.env.LOCAL_DATA_DIR || "data")
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-")
const copyDir = (from, to, filter) => fs.cpSync(from, to, { recursive: true, filter, errorOnExist: true, force: false })
const fail = (message) => { console.error(message); process.exit(1) }

if (command === "backup") {
  if (!fs.existsSync(dataDir)) fail(`No data folder at ${dataDir}. Nothing to back up.`)
  const target = path.resolve("backups", `data-${stamp()}`)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  copyDir(dataDir, target)
  console.log(`Backup written to ${target}`)
  console.log("Stop the server before backing up, so the database and images match. Keep a copy on a USB stick too.")
} else if (command === "restore") {
  const source = args.find((a) => !a.startsWith("--"))
  if (!source || !fs.existsSync(path.join(source, "wisata-riau.db"))) fail("Give a backup folder that contains wisata-riau.db, e.g. backups\\data-2026-...")
  if (!args.includes("--yes")) fail("This replaces the current data with the backup (the current data is moved aside, not deleted). Stop the server, then add --yes to continue.")
  if (fs.existsSync(dataDir)) {
    const aside = `${dataDir}-before-restore-${stamp()}`
    fs.renameSync(dataDir, aside)
    console.log(`Current data moved to ${aside}`)
  }
  copyDir(path.resolve(source), dataDir)
  console.log(`Restored ${source} to ${dataDir}. Start the server again.`)
} else if (command === "package") {
  const outIndex = args.indexOf("--out")
  const target = path.resolve(outIndex >= 0 ? args[outIndex + 1] : path.join("..", `wisata-riau-presentation-${stamp().slice(0, 10)}`))
  const root = process.cwd()
  if (fs.existsSync(target)) fail(`${target} already exists. Choose another --out folder.`)
  if (target.startsWith(root + path.sep)) fail("The output folder must be outside the project folder.")
  const skip = new Set(["node_modules", ".next", ".git", "backups", ".tmp", ".figaro"])
  const withData = !args.includes("--no-data")
  copyDir(root, target, (file) => {
    const rel = path.relative(root, file)
    const top = rel.split(path.sep)[0]
    if (skip.has(top) || top.startsWith("data-backup-") || top.includes("-before-restore-")) return false
    if (/^\.env($|\.)/.test(path.basename(file)) && path.basename(file) !== ".env.local.example") return false
    return top !== "data"
  })
  if (withData && fs.existsSync(dataDir))
    copyDir(dataDir, path.join(target, "data"), (file) => path.basename(file) !== ".local-secret")
  else if (withData) console.log(`Warning: no data folder at ${dataDir}; the package has no data.`)
  console.log(`Package folder: ${target}`)
  console.log(withData ? "Includes data/ (database and images). Login cookies secret and .env files are not included." : "Without data/. Run pnpm local:seed on the target.")
  console.log("node_modules and .next are not copied. On the target run: pnpm install, pnpm local:build, pnpm local:start.")
} else {
  fail("Usage: backup | restore <folder> --yes | package [--no-data] [--out <folder>]")
}

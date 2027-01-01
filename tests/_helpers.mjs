import fs from "node:fs"
import path from "node:path"

export const base = process.env.TEST_BASE_URL
export const adminEmail = process.env.TEST_ADMIN_EMAIL
export const adminPassword = process.env.TEST_ADMIN_PASSWORD
if (!base || !adminEmail || !adminPassword) throw new Error("Set TEST_BASE_URL, TEST_ADMIN_EMAIL and TEST_ADMIN_PASSWORD.")
export const run = Date.now().toString(36)
const json = { "Content-Type": "application/json" }
export const call = (p, init = {}) => fetch(new URL(p, base), { redirect: "manual", ...init })
export const cookieFrom = (response, name) => response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(";")[0] ?? null
export const api = (cookie, method, p, body) =>
  call(p, { method, headers: { ...json, ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
export const j = async (cookie, method, p, body) => {
  const response = await api(cookie, method, p, body)
  return { status: response.status, body: await response.json().catch(() => ({})) }
}
export async function adminLogin() {
  const r = await api(null, "POST", "/api/admins/login", { email: adminEmail, password: adminPassword })
  if (r.status !== 200) throw new Error("admin login failed")
  return cookieFrom(r, "payload-token")
}
export async function destLogin(email, password) {
  const r = await api(null, "POST", "/manage/api/login", { email, password })
  return { status: r.status, cookie: cookieFrom(r, "dest-session"), body: await r.json().catch(() => ({})) }
}
export async function restLogin(email, password) {
  const r = await api(null, "POST", "/api/destination-admins/login", { email, password })
  return cookieFrom(r, "payload-token")
}
export const seedImage = (name = "ulu-kasok-original.jpg") => fs.readFileSync(path.resolve("seed/media", name))
export const seedImages = () => fs.readdirSync(path.resolve("seed/media")).filter((f) => /\.jpe?g$/i.test(f) && fs.statSync(path.resolve("seed/media", f)).size < 900_000)
export function uploadForm(buffer, filename, fields) {
  const form = new FormData()
  form.set("file", new File([buffer], filename, { type: "image/jpeg" }))
  form.set("_payload", JSON.stringify(fields))
  return form
}
export const mediaDir = path.resolve(process.env.LOCAL_MEDIA_DIR || "data/media")
export const text = async (p, cookie) => (await call(p, { headers: cookie ? { Cookie: cookie } : {} })).text()
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

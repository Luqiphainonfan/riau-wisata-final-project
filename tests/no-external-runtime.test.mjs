// Offline guarantee: pages and their stylesheets/scripts reference only this origin (no CDN, fonts or services).
// Plain anchor links to credits/maps are allowed: they are never needed to render or use the app.
import test from "node:test"
import assert from "node:assert/strict"
import { adminLogin, base, call } from "./_helpers.mjs"

const pages = ["/", "/destinations", "/destinations/candi-muara-takus", "/stories", "/plan-your-trip", "/things-to-do", "/manage/login", "/admin/login"]
const external = (html) => {
  const found = new Set()
  // resource-loading attributes only: src, <link href>, srcset, inline @import/url()
  for (const m of html.matchAll(/<(?:script|img|iframe|source|video|audio|link)\b[^>]*?\b(?:src|href|srcSet|srcset)=["'](https?:)?\/\/([^"'/]+)/gi)) {
    if (/^<link/i.test(m[0]) && !/rel=["'](stylesheet|preload|icon|modulepreload|preconnect|dns-prefetch)/i.test(m[0])) continue
    if (m[2] !== new URL(base).host) found.add(m[2])
  }
  for (const m of html.matchAll(/url\(\s*["']?https?:\/\/([^"')\/]+)/gi)) found.add(m[1])
  return [...found]
}
test("public, management and admin pages load nothing from other origins", async () => {
  const cookie = await adminLogin()
  for (const p of [...pages, "/admin", "/admin/collections/destinations", "/manage", "/manage/submissions"]) {
    const html = await (await call(p, { headers: { Cookie: cookie } })).text()
    assert.deepEqual(external(html), [], `${p} references external resources`)
    // same check for the stylesheets it links
    for (const css of html.matchAll(/href="(\/_next\/static[^"]+\.css[^"]*)"/g)) {
      const body = await (await call(css[1])).text()
      assert.deepEqual(external(`<style>${body}</style>`), [], `${css[1]} imports external resources`)
    }
  }
})

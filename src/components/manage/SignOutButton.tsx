"use client"
import { useRouter } from "next/navigation"
import { useState } from "react"

export default function SignOutButton({ role }: { role: "main" | "destination" }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function signOut() {
    setBusy(true)
    try {
      if (role === "main") {
        // The Main Administrator session is the CMS session; end it the way the CMS does.
        window.location.assign("/admin/logout")
        return
      }
      await fetch("/manage/api/logout", { method: "POST" })
      router.replace("/manage/login")
      router.refresh()
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" className="quiet-button" onClick={signOut} disabled={busy}>
      {busy ? "Signing out…" : "Sign out"}
    </button>
  )
}

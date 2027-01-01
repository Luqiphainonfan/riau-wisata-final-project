"use client"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

export default function LoginForm() {
  const router = useRouter()
  const [error, setError] = useState("")
  const [show, setShow] = useState(false)
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError("")
    setBusy(true)
    try {
      const response = await fetch("/manage/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        setError(body.error || "Sign-in failed. Try again.")
        return
      }
      start(() => {
        router.replace("/manage")
        router.refresh()
      })
    } catch {
      setError("The server could not be reached. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="login-form" onSubmit={submit} noValidate aria-describedby={error ? "login-error" : undefined}>
      <h2>Sign in</h2>
      <p>Destination administrators use the account created for them by the Main Administrator.</p>
      {error && (
        <div id="login-error" className="notice error" role="alert">
          {error}
        </div>
      )}
      <label>
        Email address
        <input name="email" type="email" autoComplete="username" required aria-invalid={Boolean(error) || undefined} />
      </label>
      <label className="password-control">
        Password
        <input name="password" type={show ? "text" : "password"} autoComplete="current-password" required aria-invalid={Boolean(error) || undefined} />
        <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show}>
          {show ? "Hide" : "Show"}
        </button>
      </label>
      <button className="button primary" type="submit" disabled={busy || pending}>
        {busy || pending ? "Signing in…" : "Sign in"} <span aria-hidden="true">→</span>
      </button>
      <div className="demo-credentials">
        <small>
          There is no public registration. Need an account or access to another destination? Ask the Main Administrator. Main
          Administrators sign in at <a className="underline" href="/admin/login">/admin/login</a>.
        </small>
      </div>
    </form>
  )
}

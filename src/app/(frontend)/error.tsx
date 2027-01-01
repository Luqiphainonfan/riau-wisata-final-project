"use client"

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="sprint-page" role="alert">
      <h1>The local content could not be loaded.</h1>
      <p>
        The website could not read its local database or media. Run{" "}
        <code>pnpm local:init</code> to check and restore the local data, then
        try again.
      </p>
      <button className="button dark" onClick={reset}>
        Try again
      </button>
    </section>
  )
}

import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Management — Wisata Riau",
  robots: { index: false, follow: false },
}

export default function ManageLayout({ children }: { children: React.ReactNode }) {
  return <section className="sprint-page admin-page manage-page">{children}</section>
}

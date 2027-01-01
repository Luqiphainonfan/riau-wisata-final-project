"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import "./tourism-admin.css"

export default function AdminDashboardLink() {
  const pathname = usePathname()
  const active = pathname === "/admin" || pathname === "/admin/"
  return (
    <>
    <Link
      href="/admin"
      className="admin-dashboard-link"
      aria-current={active ? "page" : undefined}
      data-active={active || undefined}
    >
      <span aria-hidden="true">⌂</span> Dashboard
    </Link>
    <Link href="/manage/submissions?status=pending" className="admin-dashboard-link">
      <span aria-hidden="true">✓</span> Approvals
    </Link>
    </>
  )
}

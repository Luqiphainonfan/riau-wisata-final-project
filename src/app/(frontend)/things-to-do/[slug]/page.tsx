import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { ActivityDestinations } from "@/components/ActivityViews"
import { getActivities, getActivityPage } from "@/lib/tourism"

export async function generateStaticParams() {
  return (await getActivities()).map((a) => ({ slug: a.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const data = await getActivityPage((await params).slug)
  return data
    ? {
        title: `${data.activity.name} in Riau — Wisata Riau`,
        description: data.activity.summary,
      }
    : { title: "Activity not found — Wisata Riau" }
}

export default async function ActivityPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const data = await getActivityPage((await params).slug)
  if (!data) notFound()
  const { activity } = data
  return (
    <section className="sprint-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a>
        <span>/</span>
        <a href="/things-to-do">Things to do</a>
        <span>/</span>
        <span>{activity.name}</span>
      </nav>
      <div className="catalog-heading">
        <span className="eyebrow">Things to do</span>
        <h1>{activity.name}</h1>
        <p>{activity.description || activity.summary}</p>
      </div>
      <ActivityDestinations
        activityId={activity.id}
        activityName={activity.name}
        records={data.records}
        total={data.total}
        totalPages={data.totalPages}
        regions={data.regions}
      />
    </section>
  )
}

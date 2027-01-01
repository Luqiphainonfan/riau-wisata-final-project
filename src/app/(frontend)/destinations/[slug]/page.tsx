import { notFound } from "next/navigation"
import { Detail } from "@/components/DestinationViews"
import { getCatalog, getDestination, getSameRegion } from "@/lib/tourism"

export async function generateStaticParams() {
  const { records } = await getCatalog()
  return records.map((d) => ({ slug: d.slug }))
}
export default async function DestinationPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const destination = await getDestination(slug)
  if (!destination) notFound()
  const related = await getSameRegion(destination.regionId, destination.slug)
  return <Detail destination={destination} related={related} />
}

import Catalog from "@/components/Catalog"
import { getCatalog } from "@/lib/tourism"

export default async function DestinationsPage() {
  return <Catalog {...await getCatalog()} />
}

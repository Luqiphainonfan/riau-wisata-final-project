import type { GlobalConfig } from "payload"
import { tourismAdmin } from "../collections/Destinations"
import { invalidateTourism } from "../hooks/invalidateTourism"

export const Home: GlobalConfig = {
  slug: "home",
  label: "Homepage photography",
  access: { read: () => true, update: tourismAdmin },
  hooks: {
    afterChange: [
      ({ doc }) => {
        invalidateTourism()
        return doc
      },
    ],
  },
  fields: [
    { name: "hero", type: "upload", relationTo: "media" },
    { name: "city", type: "upload", relationTo: "media" },
    { name: "highlands", type: "upload", relationTo: "media" },
    { name: "mosque", type: "upload", relationTo: "media" },
    {
      name: "highlights",
      type: "array",
      maxRows: 4,
      fields: [
        { name: "month", label: "Heading", type: "text", required: true },
        { name: "place", type: "text", required: true },
        { name: "image", type: "upload", relationTo: "media" },
      ],
    },
  ],
}

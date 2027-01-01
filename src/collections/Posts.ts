import type { CollectionConfig } from "payload"
import { tourismAdmin } from "./Destinations"

export const Posts: CollectionConfig = {
  slug: "posts",
  admin: {
    useAsTitle: "title",
    group: "Wisata Riau",
    defaultColumns: ["title", "_status", "publishedAt", "updatedAt"],
    description:
      "Not shown on the public website. Use Stories for the curated Stories page.",
  },
  defaultSort: "-publishedAt",
  versions: { drafts: true, maxPerDoc: 10 },
  access: {
    read: ({ req }) =>
      req.user?.collection === "admins"
        ? true
        : { _status: { equals: "published" } },
    create: tourismAdmin,
    update: tourismAdmin,
    delete: tourismAdmin,
  },
  hooks: {
    beforeChange: [
      ({ data, originalDoc }) => {
        if (
          data._status === "published" &&
          !data.publishedAt &&
          !originalDoc?.publishedAt
        )
          data.publishedAt = new Date().toISOString()
        return data
      },
    ],
  },
  fields: [
    {
      name: "title",
      type: "text",
      required: true,
      maxLength: 200,
      validate: (value: unknown) =>
        (typeof value === "string" && value.trim().length >= 3) ||
        "Enter a headline of at least 3 characters.",
    },
    { name: "slug", type: "slug", useAsSlug: "title" },
    { name: "excerpt", type: "textarea", maxLength: 400 },
    { name: "coverImage", type: "upload", relationTo: "media" },
    { name: "content", type: "richText" },
    {
      name: "publishedAt",
      type: "date",
      admin: {
        position: "sidebar",
        date: { pickerAppearance: "dayAndTime" },
        description: "Set automatically on first publish; editable.",
      },
    },
  ],
}

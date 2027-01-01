import { APIError } from "payload"
import type { CollectionConfig } from "payload"
import { tourismAdmin } from "./Destinations"
import { invalidateTourism } from "../hooks/invalidateTourism"

export const Activities: CollectionConfig = {
  slug: "activities",
  access: {
    read: () => true,
    create: tourismAdmin,
    update: tourismAdmin,
    delete: tourismAdmin,
  },
  admin: {
    useAsTitle: "name",
    group: "Wisata Riau",
    defaultColumns: ["name", "order", "destinations", "updatedAt"],
    description:
      "Traveler-interest groups for the Things to Do pages. Assign them from each destination.",
  },
  defaultSort: "order",
  hooks: {
    afterChange: [
      ({ doc, previousDoc }) => {
        invalidateTourism(undefined, undefined, {
          activities: [doc.slug, previousDoc?.slug],
        })
        return doc
      },
    ],
    afterDelete: [
      ({ doc }) => {
        invalidateTourism(undefined, undefined, { activities: [doc.slug] })
        return doc
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const result = await req.payload.count({
          collection: "destinations",
          where: { activities: { in: [id] } },
          overrideAccess: false,
          user: req.user,
          req,
        })
        if (result.totalDocs)
          throw new APIError(
            `This activity group is linked to ${result.totalDocs} destination(s). Remove it from those destinations before deleting it.`,
            409,
            undefined,
            true,
          )
      },
    ],
  },
  fields: [
    {
      name: "name",
      type: "text",
      required: true,
      unique: true,
      maxLength: 100,
      validate: (value: unknown) =>
        (typeof value === "string" && value.trim().length >= 3) ||
        "Enter an activity name of at least 3 characters.",
    },
    { name: "slug", type: "slug", useAsSlug: "name" },
    { name: "summary", type: "textarea", required: true, maxLength: 300 },
    { name: "description", type: "textarea", maxLength: 5000 },
    { name: "image", type: "upload", relationTo: "media" },
    {
      name: "order",
      type: "number",
      defaultValue: 0,
      min: 0,
      index: true,
      admin: {
        position: "sidebar",
        description: "Lower numbers appear first on the Things to Do page.",
      },
    },
    {
      name: "destinations",
      type: "join",
      collection: "destinations",
      on: "activities",
      admin: { description: "Destinations assigned to this group." },
    },
  ],
}

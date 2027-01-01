import type { CollectionConfig } from "payload"
import { APIError, createFolderField, createTagField } from "payload"
import { tourismAdmin } from "./Destinations"
import { invalidateTourism } from "../hooks/invalidateTourism"
import { validateImage } from "../lib/validate-image"
import { purgeVersionsReferencing } from "../lib/purge-versions"

export const Media: CollectionConfig = {
  slug: "media",
  access: {
    read: () => true,
    create: tourismAdmin,
    update: tourismAdmin,
    delete: tourismAdmin,
  },
  hooks: {
    beforeChange: [
      // Managed upload preflights have not materialized the file yet.
      // Validate only once Payload has prepared the actual upload for saving.
      async ({ req, data }) => {
        if (req.file) {
          try {
            await validateImage(req.file)
          } catch (error) {
            throw new APIError(
              error instanceof Error ? error.message : "Invalid image.",
              400,
              undefined,
              true,
            )
          }
        }
        return data
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const destinations = await req.payload.count({
          collection: "destinations",
          where: { image: { equals: id } },
          req,
          user: req.user,
          overrideAccess: false,
        })
        // Gallery photographs are array rows; find any destination whose gallery uses this image.
        const gallery = await req.payload.count({
          collection: "destinations",
          where: { "gallery.image": { equals: id } },
          req,
          user: req.user,
          overrideAccess: false,
        })
        const activities = await req.payload.count({
          collection: "activities",
          where: { image: { equals: id } },
          req,
          user: req.user,
          overrideAccess: false,
        })
        const stories = await req.payload.count({
          collection: "stories",
          where: { image: { equals: id } },
          req,
          user: req.user,
          overrideAccess: false,
        })
        const posts = await req.payload.count({
          collection: "posts",
          where: { coverImage: { equals: id } },
          req,
          user: req.user,
          overrideAccess: false,
        })
        const home = await req.payload.findGlobal({
          slug: "home",
          depth: 0,
          req,
          user: req.user,
          overrideAccess: false,
        })
        const usedByHome = [
          home.hero,
          home.city,
          home.highlands,
          home.mosque,
          ...(home.highlights ?? []).map((h) => h.image),
        ].some((value) => value === id)
        if (
          destinations.totalDocs ||
          gallery.totalDocs ||
          activities.totalDocs ||
          posts.totalDocs ||
          stories.totalDocs ||
          usedByHome
        )
          throw new APIError("This image is in use. Replace or unlink it before deleting it.", 409, undefined, true)
        // Old version snapshots that still mention the image would block the delete (NOT NULL in history).
        await purgeVersionsReferencing(req, "destinations", { or: [{ "version.image": { equals: id } }, { "version.gallery.image": { equals: id } }] })
        await purgeVersionsReferencing(req, "stories", { "version.image": { equals: id } })
      },
    ],
    afterChange: [
      ({ doc }) => {
        invalidateTourism(undefined, undefined, { stories: true })
        return doc
      },
    ],
    afterDelete: [
      ({ doc }) => {
        invalidateTourism(undefined, undefined, { stories: true })
        return doc
      },
    ],
  },
  fields: [
    {
      name: "alt",
      type: "text",
      required: true,
    },
    {
      name: "credit",
      type: "text",
      maxLength: 300,
      admin: { description: "Photographer and licence shown beside the photograph, e.g. Photo: A. Name, CC BY-SA 4.0." },
    },
    {
      name: "sourceUrl",
      label: "Source URL",
      type: "text",
      maxLength: 500,
      admin: { description: "Where the photograph and its licence can be verified." },
      validate: (value: unknown) => {
        if (!value) return true
        try {
          return ["https:", "http:"].includes(new URL(String(value)).protocol) || "Use an HTTP(S) URL."
        } catch {
          return "Use a valid HTTP(S) URL."
        }
      },
    },
    createFolderField({ relationTo: "folders" }),
    createTagField({ relationTo: "tags" }),
  ],
  upload: {
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
    modifyResponseHeaders: ({ headers }) => {
      headers.set("Cache-Control", "public, max-age=60, s-maxage=60")
      return headers
    },
  },
}

import type { CollectionConfig, Validate } from "payload"
import { tourismAdmin } from "./Destinations"
import { invalidateTourism } from "../hooks/invalidateTourism"

export const storyCategories = [
  { label: "Destinations", value: "destinations" },
  { label: "Culture", value: "culture" },
  { label: "Nature", value: "nature" },
  { label: "Culinary", value: "culinary" },
  { label: "Events", value: "events" },
  { label: "Travel News", value: "travel-news" },
] as const

const trimmed = (min: number, message: string): Validate<string> => (value) =>
  (typeof value === "string" && value.trim().length >= min) || message

// Only absolute http(s) links are accepted; javascript:, data: and relative URLs are rejected.
const httpUrl =
  (required: boolean): Validate<string> =>
  (value) => {
    if (!value) return required ? "Enter the original article URL." : true
    try {
      const url = new URL(value)
      return ["http:", "https:"].includes(url.protocol) || "The link must start with http:// or https://."
    } catch {
      return "Enter a complete link, for example https://example.com/article."
    }
  }

export const Stories: CollectionConfig = {
  slug: "stories",
  labels: { singular: "Story", plural: "Stories" },
  admin: {
    useAsTitle: "title",
    group: "Wisata Riau",
    defaultColumns: ["title", "category", "sourceName", "publishedOn", "featured"],
    description:
      "Curated stories for the public Stories page: a short original summary that links to the original article. Only one story can be featured.",
  },
  defaultSort: "-publishedOn",
  access: {
    read: () => true,
    create: tourismAdmin,
    update: tourismAdmin,
    delete: tourismAdmin,
  },
  hooks: {
    afterChange: [
      async ({ doc, req, context }) => {
        // A single featured story: turn the flag off on every other story.
        if (doc.featured && !context.skipFeaturedSync) {
          const others = await req.payload.find({
            collection: "stories",
            where: { and: [{ featured: { equals: true } }, { id: { not_equals: doc.id } }] },
            pagination: false,
            depth: 0,
            overrideAccess: true,
            req,
          })
          for (const other of others.docs)
            await req.payload.update({
              collection: "stories",
              id: other.id,
              data: { featured: false },
              overrideAccess: true,
              context: { skipFeaturedSync: true },
              req,
            })
        }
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
      name: "title",
      type: "text",
      required: true,
      maxLength: 120,
      validate: trimmed(5, "Enter a headline of at least 5 characters."),
      admin: { description: "Your own engaging headline (Bahasa Indonesia)." },
    },
    {
      name: "summary",
      type: "textarea",
      required: true,
      minLength: 60,
      maxLength: 400,
      validate: trimmed(60, "Write a summary of at least 60 characters (about 30 to 50 words)."),
      admin: { description: "Short original summary, about 30 to 50 words. Do not paste sentences from the article." },
    },
    {
      name: "category",
      type: "select",
      required: true,
      options: [...storyCategories],
      admin: { position: "sidebar" },
    },
    { name: "featured", type: "checkbox", defaultValue: false, admin: { position: "sidebar", description: "Show as the large story at the top." } },
    {
      name: "image",
      type: "upload",
      relationTo: "media",
      required: true,
      admin: { description: "A photo that matches the story's place or subject. Add the credit below." },
    },
    {
      name: "imageCredit",
      type: "text",
      maxLength: 240,
      admin: { description: "Photographer, licence and source, for example: Foto: Nama, CC BY-SA 4.0, Wikimedia Commons." },
    },
    { name: "imageCreditUrl", type: "text", validate: httpUrl(false), admin: { description: "Optional link to the image source or licence page." } },
    {
      name: "originalTitle",
      type: "text",
      required: true,
      maxLength: 300,
      validate: trimmed(5, "Enter the exact title of the original article."),
    },
    { name: "sourceName", type: "text", required: true, maxLength: 120, validate: trimmed(2, "Enter the publication name.") },
    {
      name: "sourceUrl",
      type: "text",
      required: true,
      unique: true,
      index: true,
      validate: httpUrl(true),
      admin: { description: "Link to the original article. Each article can be added only once." },
    },
    {
      name: "publishedOn",
      type: "date",
      required: true,
      admin: { date: { pickerAppearance: "dayOnly", displayFormat: "d MMM yyyy" }, description: "Publication date of the original article." },
    },
  ],
}

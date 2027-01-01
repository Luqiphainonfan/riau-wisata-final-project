import { APIError, ValidationError } from "payload"
import type { Access, CollectionConfig, NumberFieldSingleValidation, TextFieldValidation } from "payload"
import { text } from "payload/shared"
import { invalidateTourism } from "../hooks/invalidateTourism"
import { mustExist } from "../lib/validate-relation"
import { isMainAdminUser } from "../access/roles"
import { purgeVersionsReferencing } from "../lib/purge-versions"

// Only the Main Administrator (Payload Admin user) writes published content. Destination administrators propose
// changes through destination-submissions and never touch these collections directly.
export const tourismAdmin: Access = ({ req }) => isMainAdminUser(req.user)
const access = {
  read: () => true,
  create: tourismAdmin,
  update: tourismAdmin,
  delete: tourismAdmin,
}

// Latitude/longitude: decimal degrees (negative = south / west). A custom
// validate replaces Payload's built-in min/max message, so check for
// non-numbers first, then give a range message that names the field and its
// limits. A coordinate is only meaningful as a pair, so one without the other is
// rejected with a message on the missing field.
const coordinate = (
  label: string,
  other: "latitude" | "longitude",
  otherLabel: string,
  min: number,
  max: number,
): NumberFieldSingleValidation =>
  ((value, options) => {
    const empty = value === null || value === undefined || (value as unknown) === ""
    if (empty) {
      const sibling = (options.siblingData as Record<string, unknown> | undefined)?.[other]
      const siblingSet = sibling !== null && sibling !== undefined && sibling !== ""
      return siblingSet ? `Enter a ${label.toLowerCase()} too — ${otherLabel.toLowerCase()} is set, and coordinates need both.` : true
    }
    // Non-numeric text reaches validate as NaN, so check for it explicitly.
    const n = typeof value === "string" ? Number(value) : value
    if (typeof n !== "number" || !Number.isFinite(n)) return `${label} must be a decimal number, for example ${min < -90 ? "101.4478" : "-0.5333"}.`
    if (n < min || n > max) return `${label} must be between ${min} and ${max} degrees (you entered ${n}).`
    return true
  }) as NumberFieldSingleValidation

// Payload turns text into numbers with parseFloat before any field validator
// runs, so "1.2.3" would be stored as 1.2 and "12abc" as 12. Reject such raw text
// up front (the Admin number inputs never send it; direct API calls can).
const rejectMalformedCoordinates: NonNullable<CollectionConfig["hooks"]>["beforeOperation"] = [
  ({ args, operation, req }) => {
    const data = (args as { data?: Record<string, unknown> }).data
    if ((operation === "create" || operation === "update") && data && typeof data === "object") {
      const errors = (["latitude", "longitude"] as const).flatMap((name) => {
        const value = data[name]
        if (typeof value !== "string" || value.trim() === "" || /^-?\d+(\.\d+)?$/.test(value.trim())) return []
        const label = name === "latitude" ? "Latitude" : "Longitude"
        return [{ label, path: name, message: `${label} must be a decimal number, for example ${name === "latitude" ? "-0.5333" : "101.4478"}.` }]
      })
      if (errors.length) throw new ValidationError({ collection: "destinations", errors }, req.t)
    }
    return args
  },
]

export const Regions: CollectionConfig = {
  slug: "regions",
  admin: { useAsTitle: "name", group: "Wisata Riau" },
  access,
  hooks: {
    afterChange: [
      ({ doc }) => {
        invalidateTourism()
        return doc
      },
    ],
    afterDelete: [
      ({ doc }) => {
        invalidateTourism()
        return doc
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const result = await req.payload.count({
          collection: "destinations",
          where: { region: { equals: id } },
          overrideAccess: false,
          user: req.user,
          req,
        })
        if (result.totalDocs)
          throw new APIError("This region is used by destinations. Reassign them before deleting it.", 409, undefined, true)
        await purgeVersionsReferencing(req, "destinations", { "version.region": { equals: id } })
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
    },
    { name: "slug", type: "slug", useAsSlug: "name" },
  ],
}

export const Categories: CollectionConfig = {
  slug: "categories",
  admin: { useAsTitle: "name", group: "Wisata Riau" },
  access,
  hooks: {
    afterChange: [
      ({ doc }) => {
        invalidateTourism()
        return doc
      },
    ],
    afterDelete: [
      ({ doc }) => {
        invalidateTourism()
        return doc
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        const result = await req.payload.count({
          collection: "destinations",
          where: { category: { equals: id } },
          overrideAccess: false,
          user: req.user,
          req,
        })
        if (result.totalDocs)
          throw new APIError("This category is used by destinations. Reassign them before deleting it.", 409, undefined, true)
        await purgeVersionsReferencing(req, "destinations", { "version.category": { equals: id } })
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
    },
    { name: "slug", type: "slug", useAsSlug: "name" },
  ],
}

export const Destinations: CollectionConfig = {
  slug: "destinations",
  access,
  admin: {
    useAsTitle: "name",
    group: "Wisata Riau",
    defaultColumns: ["image", "name", "region", "category", "updatedAt"],
    preview: (doc) => `/destinations/${doc.slug}`,
    description:
      "Published destinations. Changes proposed by destination administrators appear under Destination submissions and only replace this content once you approve them.",
  },
  hooks: {
    beforeOperation: rejectMalformedCoordinates,
    afterChange: [
      ({ doc, previousDoc }) => {
        invalidateTourism(doc.slug, previousDoc?.slug)
        return doc
      },
    ],
    afterDelete: [
      ({ doc }) => {
        invalidateTourism(doc.slug)
        return doc
      },
    ],
  },
  fields: [
    { name: "slug", type: "slug", useAsSlug: "name" },
    {
      type: "tabs",
      tabs: [
        {
          label: "Basic information",
          description: "What the destination is called and how it is described.",
          fields: [
            {
              name: "name",
              type: "text",
              required: true,
              maxLength: 160,
              index: true,
              admin: { description: "The public name of the destination, at least 3 characters." },
              // A custom validate replaces Payload's built-in checks, so run the
              // default text validation (required, maxLength) first.
              validate: ((value, options) => {
                const base = text(value, options)
                if (base !== true) return base
                return (
                  (typeof value === "string" && value.trim().length >= 3) ||
                  "Enter a destination name of at least 3 characters."
                )
              }) as TextFieldValidation,
            },
            {
              name: "summary",
              label: "Short description",
              type: "textarea",
              required: true,
              maxLength: 400,
              admin: { description: "One or two sentences used on cards and search results. Up to 400 characters." },
            },
            {
              name: "description",
              label: "Full description",
              type: "textarea",
              required: true,
              maxLength: 20000,
              admin: { description: "The full introduction shown on the destination page. Separate paragraphs with a blank line." },
            },
            {
              name: "category",
              type: "relationship",
              relationTo: "categories",
              required: true,
              index: true,
              validate: mustExist("categories", "category"),
              admin: { description: "The destination category used by filters." },
            },
            {
              name: "informationNote",
              label: "Information note",
              type: "textarea",
              admin: {
                description:
                  "Disclose sample, unverified information or illustrative photography. Shown under the photograph on the destination page.",
              },
            },
          ],
        },
        {
          label: "Location details",
          description: "Where visitors can find the destination. Leave coordinates empty when they are not known: nothing is guessed.",
          fields: [
            {
              name: "region",
              label: "Region / Kabupaten / Kota",
              type: "relationship",
              relationTo: "regions",
              required: true,
              index: true,
              validate: mustExist("regions", "region"),
              admin: { description: "The kabupaten or kota the destination belongs to." },
            },
            {
              name: "address",
              label: "Full address",
              type: "textarea",
              maxLength: 1000,
              admin: {
                placeholder: "Street, village / district, city, province",
                description: "Street address shown on the destination page. Up to 1000 characters.",
              },
            },
            {
              type: "row",
              fields: [
                {
                  name: "latitude",
                  type: "number",
                  min: -90,
                  max: 90,
                  validate: coordinate("Latitude", "longitude", "Longitude", -90, 90),
                  admin: {
                    components: { Field: "/components/CoordinateField#default" },
                    step: 0.000001,
                    placeholder: "-0.5333",
                    description: "Decimal degrees from -90 to 90. Southern latitudes are negative. Enter together with longitude.",
                  },
                },
                {
                  name: "longitude",
                  type: "number",
                  min: -180,
                  max: 180,
                  validate: coordinate("Longitude", "latitude", "Latitude", -180, 180),
                  admin: {
                    components: { Field: "/components/CoordinateField#default" },
                    step: 0.000001,
                    placeholder: "101.4478",
                    description: "Decimal degrees from -180 to 180. Western longitudes are negative. Enter together with latitude.",
                  },
                },
              ],
            },
          ],
        },
        {
          label: "Visitor information",
          description: "Practical details. Leave a field empty when it is unknown; the page then says the information is not available.",
          fields: [
            {
              name: "hours",
              label: "Opening hours",
              type: "text",
              maxLength: 300,
              admin: { placeholder: "Daily 08:00-17:00", description: "When visitors can enter. Up to 300 characters." },
            },
            {
              name: "fee",
              label: "Entrance fee / ticket price",
              type: "text",
              maxLength: 200,
              admin: { placeholder: "Free, or Rp 10.000 adults / Rp 5.000 children", description: "Up to 200 characters." },
            },
            {
              name: "facilities",
              label: "Available facilities",
              type: "textarea",
              maxLength: 2000,
              admin: { description: "One facility per line, for example parking, toilets, prayer room, guide service." },
            },
          ],
        },
        {
          label: "Contact & website",
          fields: [
            {
              name: "contact",
              label: "Contact information",
              type: "text",
              maxLength: 200,
              admin: { description: "Phone number, e-mail address or the office to ask. Up to 200 characters." },
            },
            {
              name: "website",
              label: "Official website",
              type: "text",
              admin: { placeholder: "https://example.go.id", description: "A full address starting with http:// or https://." },
              validate: (value: unknown) => {
                if (!value) return true
                if (String(value).length > 500) return "Use a URL of 500 characters or fewer."
                try {
                  return (
                    ["https:", "http:"].includes(new URL(String(value)).protocol) ||
                    "Use an HTTP(S) URL."
                  )
                } catch {
                  return "Use a valid HTTP(S) URL."
                }
              },
            },
          ],
        },
        {
          label: "Photography",
          description: "Use photographs that show this destination. Credit the photographer in the Media library.",
          fields: [
            {
              name: "image",
              label: "Main photograph",
              type: "upload",
              relationTo: "media",
              validate: mustExist("media", "image", "upload"),
              admin: { description: "Leave empty when no suitable photograph exists: the page then shows a clearly marked placeholder." },
            },
            {
              name: "gallery",
              label: "Photo gallery",
              type: "array",
              maxRows: 12,
              admin: { description: "Additional photographs of this destination (up to 12)." },
              fields: [
                { name: "image", type: "upload", relationTo: "media", required: true, validate: mustExist("media", "image", "upload") },
                { name: "caption", type: "text", maxLength: 200 },
              ],
            },
          ],
        },
        {
          label: "Things to Do",
          fields: [
            {
              name: "activities",
              label: "Things to Do",
              type: "relationship",
              relationTo: "activities",
              hasMany: true,
              index: true,
              validate: mustExist("activities", "Things to Do group"),
              admin: {
                description:
                  "Things to Do groups this destination belongs to. A destination can belong to several.",
              },
            },
          ],
        },
      ],
    },
  ],
}

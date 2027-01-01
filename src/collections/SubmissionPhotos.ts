import { APIError } from "payload"
import type { CollectionConfig, Where } from "payload"
import { isActiveDestinationAdmin, isMainAdminUser, serviceOnlyField } from "../access/roles"
import { validateImage } from "../lib/validate-image"

const MAX_PENDING_PER_ADMIN = 40
const unpromotedOf = (ownerId: number | string): Where => ({ and: [{ owner: { equals: ownerId } }, { promotedMedia: { exists: false } }] })

/**
 * Photographs uploaded by destination administrators for a submission. They live apart from the public Media
 * collection so an unapproved photograph is never readable by visitors. On approval the file is copied into
 * Media and the destination points at that copy.
 */
export const SubmissionPhotos: CollectionConfig = {
  slug: "submission-photos",
  labels: { singular: "Submission photo", plural: "Submission photos" },
  admin: {
    useAsTitle: "alt",
    group: "Administration",
    defaultColumns: ["alt", "owner", "credit", "promotedMedia", "createdAt"],
    description: "Private photographs attached to destination submissions. Visible only to their uploader and the Main Administrator.",
  },
  access: {
    read: ({ req }) => {
      if (isMainAdminUser(req.user)) return true
      if (isActiveDestinationAdmin(req.user)) return { owner: { equals: req.user!.id } }
      return false
    },
    create: ({ req }) => isMainAdminUser(req.user) || isActiveDestinationAdmin(req.user),
    update: ({ req }) => {
      if (isMainAdminUser(req.user)) return true
      if (isActiveDestinationAdmin(req.user)) return unpromotedOf(req.user!.id)
      return false
    },
    delete: ({ req }) => {
      if (isMainAdminUser(req.user)) return true
      if (isActiveDestinationAdmin(req.user)) return unpromotedOf(req.user!.id)
      return false
    },
  },
  hooks: {
    beforeChange: [
      async ({ data, operation, req }) => {
        if (req.file) {
          try {
            await validateImage(req.file)
          } catch (error) {
            throw new APIError(error instanceof Error ? error.message : "Invalid image.", 400, undefined, true)
          }
        }
        if (operation === "create" && isActiveDestinationAdmin(req.user)) {
          // The owner is always the signed-in administrator, whatever the request says.
          data.owner = req.user!.id
          const mine = await req.payload.count({
            collection: "submission-photos",
            where: { owner: { equals: req.user!.id } },
            overrideAccess: true,
            req,
          })
          if (mine.totalDocs >= MAX_PENDING_PER_ADMIN)
            throw new APIError("Too many uploaded photographs. Remove unused ones first.", 400, undefined, true)
          if (data.rightsConfirmed !== true)
            throw new APIError("Confirm that you have the right to share this photograph.", 400, undefined, true)
        }
        if (operation === "update" && isActiveDestinationAdmin(req.user)) delete data.owner
        return data
      },
    ],
  },
  fields: [
    { name: "alt", type: "text", required: true, maxLength: 300, admin: { description: "Describe what the photograph shows, for screen readers." } },
    { name: "credit", type: "text", maxLength: 300, admin: { description: "Photographer and licence, for example: Photo: A. Name, CC BY-SA 4.0." } },
    {
      name: "rightsConfirmed",
      type: "checkbox",
      defaultValue: false,
      admin: { description: "The uploader confirmed they own the photograph or have permission to publish it." },
    },
    { name: "owner", type: "relationship", relationTo: "destination-admins", index: true, access: { update: () => false }, admin: { position: "sidebar", readOnly: true } },
    {
      name: "promotedMedia",
      label: "Published as media",
      type: "relationship",
      relationTo: "media",
      index: true,
      access: { create: serviceOnlyField, update: serviceOnlyField },
      admin: { position: "sidebar", readOnly: true, description: "Set once the photograph was approved and copied into the public Media library." },
    },
  ],
  upload: {
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
    modifyResponseHeaders: ({ headers }) => {
      headers.set("Cache-Control", "private, no-store")
      return headers
    },
  },
}

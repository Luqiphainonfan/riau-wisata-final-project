import { APIError } from "payload"
import type { CollectionConfig } from "payload"
import { isActiveDestinationAdmin, isMainAdminUser, mainAdminField, mainAdminOnly } from "../access/roles"
import { acquireLoginLock, releaseLoginLock, releaseLoginLockOnError } from "../lib/login-lock"

/**
 * Destination administrators: people who look after specific destinations and propose changes that the Main
 * Administrator reviews. This is an application account, separate from Payload Admin users (`admins`):
 * it can never open /admin, and it has no write access to published content. Only the Main Administrator
 * creates accounts; there is no public registration.
 */
export const DestinationAdmins: CollectionConfig = {
  slug: "destination-admins",
  labels: { singular: "Destination administrator", plural: "Destination administrators" },
  admin: {
    useAsTitle: "name",
    group: "Administration",
    defaultColumns: ["name", "email", "status", "assignedDestinations", "lastLoginAt"],
    description:
      "Accounts for destination managers. Create an account, assign the destinations they may manage, and share the sign-in address /manage/login. They propose changes; you approve them under Destination submissions.",
  },
  auth: {
    tokenExpiration: 2 * 60 * 60,
    maxLoginAttempts: 5,
    lockTime: 10 * 60 * 1000,
    cookies: { sameSite: "Lax", secure: process.env.ADMIN_COOKIE_SECURE === "true" },
  },
  access: {
    // Never let this collection into Payload Admin, whatever its other permissions are.
    admin: () => false,
    create: mainAdminOnly,
    delete: mainAdminOnly,
    unlock: mainAdminOnly,
    read: ({ req }) => {
      if (isMainAdminUser(req.user)) return true
      if (isActiveDestinationAdmin(req.user)) return { id: { equals: req.user!.id } }
      return false
    },
    update: ({ req }) => {
      if (isMainAdminUser(req.user)) return true
      if (isActiveDestinationAdmin(req.user)) return { id: { equals: req.user!.id } }
      return false
    },
  },
  hooks: {
    beforeOperation: [acquireLoginLock],
    afterOperation: [releaseLoginLock],
    afterError: [releaseLoginLockOnError],
    beforeLogin: [
      ({ user }) => {
        if ((user as { status?: string }).status !== "active")
          throw new APIError("This account is not active. Contact the Main Administrator.", 403, undefined, true)
      },
    ],
    afterLogin: [
      async ({ user, req }) => {
        // Activity timestamp. A low-level write avoids re-running update hooks inside the login operation.
        try {
          await req.payload.db.updateOne({
            collection: "destination-admins",
            id: user.id,
            data: { lastLoginAt: new Date().toISOString() },
            returning: false,
          })
        } catch {
          // Activity bookkeeping must never block a sign-in.
        }
      },
    ],
  },
  fields: [
    { name: "name", type: "text", required: true, maxLength: 120, admin: { description: "Shown in the approval dashboard as the submitter." } },
    {
      name: "status",
      type: "select",
      required: true,
      defaultValue: "active",
      index: true,
      options: [
        { label: "Active", value: "active" },
        { label: "Suspended", value: "suspended" },
      ],
      access: { create: mainAdminField, update: mainAdminField },
      admin: { position: "sidebar", description: "Suspended accounts cannot sign in and lose all access immediately." },
    },
    {
      name: "assignedDestinations",
      label: "Assigned destinations",
      type: "relationship",
      relationTo: "destinations",
      hasMany: true,
      index: true,
      access: { create: mainAdminField, update: mainAdminField },
      admin: {
        position: "sidebar",
        description:
          "Only these destinations can be edited or have deletion requested by this administrator. New destinations can be proposed without an assignment.",
      },
    },
    {
      name: "lastLoginAt",
      type: "date",
      access: { create: () => false, update: () => false },
      admin: { position: "sidebar", readOnly: true, date: { pickerAppearance: "dayAndTime" } },
    },
  ],
}

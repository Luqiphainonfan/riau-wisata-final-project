import type { CollectionConfig } from 'payload'
import { mainAdminOnly } from '../access/roles'

export const Folders: CollectionConfig = {
  slug: 'folders',
  // Explicit: Payload's default lets any signed-in user (including destination administrators) through.
  access: { read: mainAdminOnly, create: mainAdminOnly, update: mainAdminOnly, delete: mainAdminOnly },
  admin: {
    useAsTitle: 'name',
    group: 'System',
  },
  folders: true,
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
  ],
}

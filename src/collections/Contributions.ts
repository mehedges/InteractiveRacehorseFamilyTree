import type { CollectionConfig } from 'payload'
import { staffOnly } from './Horses'

const staffField = ({ req }: { req: { user?: { collection?: string } | null } }) =>
  req.user?.collection === 'admins'

export const Contributions: CollectionConfig = {
  slug: 'contributions',
  admin: { useAsTitle: 'horseName', defaultColumns: ['horseName', 'kind', 'status', 'createdAt'] },
  access: {
    create: (args) => staffOnly(args) || args.req.context?.archiveSubmission === true,
    read: staffOnly, update: staffOnly, delete: staffOnly,
  },
  upload: {
    filesRequiredOnCreate: false,
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    modifyResponseHeaders: ({ headers }) => {
      headers.set('Cache-Control', 'private, no-store')
      headers.set('Content-Disposition', 'attachment')
      return headers
    },
  },
  fields: [
    { name: 'horseName', type: 'text', required: true, maxLength: 120 },
    { name: 'kind', type: 'select', required: true, options: ['Photograph', 'Document', 'Pedigree correction', 'Other'] },
    { name: 'notes', type: 'textarea', required: true, maxLength: 4000 },
    { name: 'email', type: 'email' },
    { name: 'status', type: 'select', defaultValue: 'pending', required: true, options: ['pending', 'accepted', 'declined'], access: { create: staffField, update: staffField }, admin: { position: 'sidebar', description: 'Accepted material must be added to the public horse record separately.' } },
  ],
}

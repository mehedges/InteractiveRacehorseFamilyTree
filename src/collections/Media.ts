import type { CollectionConfig } from 'payload'

import { createFolderField, createTagField } from 'payload'
import { invalidatePedigree } from '../lib/pedigree-cache'

export const Media: CollectionConfig = {
  slug: 'media',
  hooks: { afterChange: [invalidatePedigree], afterDelete: [invalidatePedigree] },
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      required: true,
    },
    createFolderField({ relationTo: 'folders' }),
    createTagField({ relationTo: 'tags' }),
  ],
  upload: true,
}

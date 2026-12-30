import type { Access, CollectionConfig } from 'payload'
import { invalidatePedigree } from '../lib/pedigree-cache'

export const staffOnly: Access = ({ req }) => req.user?.collection === 'admins'

export const Horses: CollectionConfig = {
  slug: 'horses',
  admin: { useAsTitle: 'name', defaultColumns: ['name', 'foaled', 'sire', 'dam'] },
  access: {
    read: () => true,
    create: staffOnly,
    update: staffOnly,
    // Horse records are permanent archive entries. Remove pedigree links instead of deleting records.
    delete: () => false,
  },
  hooks: { afterChange: [invalidatePedigree], afterDelete: [invalidatePedigree] },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'slug', type: 'slug', useAsSlug: 'name' },
    { name: 'portrait', type: 'upload', relationTo: 'media', maxDepth: 1 },
    { name: 'foaled', type: 'number', min: 1600, max: 2200 },
    { name: 'died', type: 'number', min: 1600, max: 2200 },
    { name: 'sex', type: 'select', options: ['Stallion', 'Mare', 'Gelding'] },
    { name: 'color', type: 'text' },
    { name: 'country', type: 'text', label: 'Country of origin' },
    {
      name: 'racingCountries',
      type: 'array',
      label: 'Countries raced in',
      fields: [{ name: 'country', type: 'text', required: true }],
    },
    { name: 'honor', type: 'text' },
    { name: 'biography', type: 'textarea' },
    { name: 'wikipediaTitle', type: 'text', admin: { description: 'Wikipedia article title, without the URL.' } },
    {
      name: 'wikidataId',
      type: 'text',
      index: true,
      admin: { position: 'sidebar', description: 'Wikidata entity ID used to identify imported records and prevent duplicates.' },
    },
    { name: 'sire', type: 'relationship', relationTo: 'horses', maxDepth: 0, index: true, admin: { description: 'Clear this field to unlink this horse from its sire. The horse and its offspring remain in the archive.' } },
    { name: 'dam', type: 'relationship', relationTo: 'horses', maxDepth: 0, index: true, admin: { description: 'Clear this field to unlink this horse from its dam. The horse and its offspring remain in the archive.' } },
  ],
}

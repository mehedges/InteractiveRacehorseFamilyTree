'use server'

import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { fetchHorsePreview, SECRETARIAT_IMPORT, type HorseImportPreview } from '@/lib/racehorse-importer'

type ActionResult<T> = { success: true; data: T } | { success: false; error: string }

// The create type requires a string; an empty slug lets Payload generate it from the name.
const autoSlug = ''

async function getAdminContext() {
  const payload = await getPayload({ config: await config })
  const auth = await payload.auth({ headers: await headers() })
  if (!auth.user || auth.user.collection !== 'admins') {
    throw new Error('You must be signed in as a CMS administrator to use the horse importer.')
  }
  return { payload, user: auth.user }
}

async function findExistingHorse(payload: Awaited<ReturnType<typeof getPayload>>, user: unknown, preview: HorseImportPreview) {
  const result = await payload.find({
    collection: 'horses',
    where: {
      or: [
        { wikidataId: { equals: preview.wikidataId } },
        ...(preview.wikipediaTitle ? [{ wikipediaTitle: { equals: preview.wikipediaTitle } }] : []),
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: false,
    user: user as never,
  })
  return result.docs[0] ?? null
}

export async function previewSecretariat(): Promise<ActionResult<HorseImportPreview[]>> {
  try {
    await getAdminContext()
    const [main, sire, dam] = await Promise.all([
      fetchHorsePreview(SECRETARIAT_IMPORT.main.id, 'main', SECRETARIAT_IMPORT.main.sex),
      fetchHorsePreview(SECRETARIAT_IMPORT.sire.id, 'sire', SECRETARIAT_IMPORT.sire.sex),
      fetchHorsePreview(SECRETARIAT_IMPORT.dam.id, 'dam', SECRETARIAT_IMPORT.dam.sex),
    ])
    return { success: true, data: [main, sire, dam] }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unable to retrieve horse information.' }
  }
}

export async function importSecretariat(): Promise<ActionResult<{ created: string[]; skipped: string[] }>> {
  try {
    const { payload, user } = await getAdminContext()
    const [main, sire, dam] = await Promise.all([
      fetchHorsePreview(SECRETARIAT_IMPORT.main.id, 'main', SECRETARIAT_IMPORT.main.sex),
      fetchHorsePreview(SECRETARIAT_IMPORT.sire.id, 'sire', SECRETARIAT_IMPORT.sire.sex),
      fetchHorsePreview(SECRETARIAT_IMPORT.dam.id, 'dam', SECRETARIAT_IMPORT.dam.sex),
    ])

    const created: string[] = []
    const skipped: string[] = []

    const ensureHorse = async (preview: HorseImportPreview) => {
      const existing = await findExistingHorse(payload, user, preview)
      if (existing) {
        skipped.push(preview.name)
        return existing
      }

      const doc = await payload.create({
        collection: 'horses',
        overrideAccess: false,
        user,
        data: {
          name: preview.name,
          slug: autoSlug,
          ...(preview.foaled != null ? { foaled: preview.foaled } : {}),
          ...(preview.died != null ? { died: preview.died } : {}),
          ...(preview.sex != null ? { sex: preview.sex } : {}),
          ...(preview.color != null ? { color: preview.color } : {}),
          ...(preview.country != null ? { country: preview.country } : {}),
          ...(preview.honor != null ? { honor: preview.honor } : {}),
          ...(preview.biography != null ? { biography: preview.biography } : {}),
          ...(preview.wikipediaTitle != null ? { wikipediaTitle: preview.wikipediaTitle } : {}),
          wikidataId: preview.wikidataId,
        },
      })
      created.push(preview.name)
      return doc
    }

    // Parent records are created first so Secretariat's relationships always point to real CMS documents.
    const sireDoc = await ensureHorse(sire)
    const damDoc = await ensureHorse(dam)
    const existingMain = await findExistingHorse(payload, user, main)

    if (existingMain) {
      skipped.push(main.name)
    } else {
      await payload.create({
        collection: 'horses',
        overrideAccess: false,
        user,
        data: {
          name: main.name,
          slug: autoSlug,
          ...(main.foaled != null ? { foaled: main.foaled } : {}),
          ...(main.died != null ? { died: main.died } : {}),
          ...(main.sex != null ? { sex: main.sex } : {}),
          ...(main.color != null ? { color: main.color } : {}),
          ...(main.country != null ? { country: main.country } : {}),
          ...(main.honor != null ? { honor: main.honor } : {}),
          ...(main.biography != null ? { biography: main.biography } : {}),
          ...(main.wikipediaTitle != null ? { wikipediaTitle: main.wikipediaTitle } : {}),
          wikidataId: main.wikidataId,
          sire: sireDoc.id,
          dam: damDoc.id,
        },
      })
      created.push(main.name)
    }

    return { success: true, data: { created, skipped } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'The import could not be completed.' }
  }
}

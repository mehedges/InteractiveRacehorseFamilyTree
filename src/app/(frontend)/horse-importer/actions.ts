'use server'

import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import type { Horse } from '@/payload-types'
import { discoverHorseFamily, fetchHorsePreview, searchWikidataHorses, SECRETARIAT_IMPORT, type HorseImportPreview, type PedigreeDirection } from '@/lib/racehorse-importer'

type ActionResult<T> = { success: true; data: T } | { success: false; error: string }
type HorseEnrichment = Partial<Pick<Horse, 'foaled' | 'died' | 'sex' | 'color' | 'country' | 'honor' | 'biography' | 'wikipediaTitle'>>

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

export async function enrichExistingSecretariat(): Promise<ActionResult<{ updated: string[]; unchanged: string[]; notFound: string[] }>> {
  try {
    const { payload, user } = await getAdminContext()
    const previews = await Promise.all([
      fetchHorsePreview(SECRETARIAT_IMPORT.main.id, 'main', SECRETARIAT_IMPORT.main.sex),
      fetchHorsePreview(SECRETARIAT_IMPORT.sire.id, 'sire', SECRETARIAT_IMPORT.sire.sex),
      fetchHorsePreview(SECRETARIAT_IMPORT.dam.id, 'dam', SECRETARIAT_IMPORT.dam.sex),
    ])
    const updated: string[] = []
    const unchanged: string[] = []
    const notFound: string[] = []

    for (const preview of previews) {
      const existing = await findExistingHorse(payload, user, preview)
      if (!existing) {
        notFound.push(preview.name)
        continue
      }

      const patch: HorseEnrichment = {}
      if (existing.foaled == null && preview.foaled != null) patch.foaled = preview.foaled
      if (existing.died == null && preview.died != null) patch.died = preview.died
      if (!existing.sex && preview.sex) patch.sex = preview.sex
      if (!existing.color?.trim() && preview.color) patch.color = preview.color
      if (!existing.country?.trim() && preview.country) patch.country = preview.country
      if (!existing.honor?.trim() && preview.honor) patch.honor = preview.honor
      if (!existing.biography?.trim() && preview.biography) patch.biography = preview.biography
      if (!existing.wikipediaTitle?.trim() && preview.wikipediaTitle) patch.wikipediaTitle = preview.wikipediaTitle

      if (Object.keys(patch).length === 0) {
        unchanged.push(preview.name)
        continue
      }

      await payload.update({
        collection: 'horses',
        id: existing.id,
        data: patch,
        overrideAccess: false,
        user,
      })
      updated.push(preview.name)
    }

    return { success: true, data: { updated, unchanged, notFound } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'The horse records could not be enriched.' }
  }
}



export async function searchHorses(query: string) {
  try {
    await getAdminContext()
    return { success: true as const, data: await searchWikidataHorses(query) }
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : 'Horse search failed.' }
  }
}

export async function previewHorseFamily(rootId: string, direction: PedigreeDirection, generations: number, maxHorses: number) {
  try {
    const { payload, user } = await getAdminContext()
    const discovered = await discoverHorseFamily(rootId, direction, generations, maxHorses)
    const data = await Promise.all(discovered.map(async (item) => {
      const existing = await findExistingHorse(payload, user, item.horse)
      return { ...item, existingId: existing?.id ?? null }
    }))
    return { success: true as const, data }
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : 'Pedigree discovery failed.' }
  }
}

export async function importHorseFamily(
  rootId: string,
  direction: PedigreeDirection,
  generations: number,
  maxHorses: number,
  selectedIds: string[],
): Promise<ActionResult<{ created: string[]; reused: string[]; skipped: string[] }>> {
  try {
    const { payload, user } = await getAdminContext()
    if (!Array.isArray(selectedIds) || selectedIds.length > 50 || selectedIds.some((id) => !/^Q\\d+$/.test(id))) {
      throw new Error('The selected horse list is invalid.')
    }
    const selected = new Set(selectedIds)
    const discovered = await discoverHorseFamily(rootId, direction, generations, maxHorses)
    const ordered = [...discovered].sort((a, b) => direction === 'ancestors'
      ? b.generation - a.generation
      : a.generation - b.generation)

    const docsByWikidataId = new Map<string, { id: string }>()
    const created: string[] = []
    const reused: string[] = []
    const skipped: string[] = []

    for (const item of ordered) {
      const preview = item.horse
      const existing = await findExistingHorse(payload, user, preview)
      if (existing) {
        docsByWikidataId.set(preview.wikidataId, existing)
        reused.push(preview.name)
        if (!selected.has(preview.wikidataId)) skipped.push(preview.name)
        continue
      }
      if (!selected.has(preview.wikidataId)) {
        skipped.push(preview.name)
        continue
      }

      const sire = item.sireWikidataId ? docsByWikidataId.get(item.sireWikidataId) : undefined
      const dam = item.damWikidataId ? docsByWikidataId.get(item.damWikidataId) : undefined
      const doc = await payload.create({
        collection: 'horses',
        overrideAccess: false,
        user,
        data: {
          name: preview.name,
          slug: '',
          ...(preview.foaled != null ? { foaled: preview.foaled } : {}),
          ...(preview.died != null ? { died: preview.died } : {}),
          ...(preview.sex != null ? { sex: preview.sex } : {}),
          ...(preview.color != null ? { color: preview.color } : {}),
          ...(preview.country != null ? { country: preview.country } : {}),
          ...(preview.honor != null ? { honor: preview.honor } : {}),
          ...(preview.biography != null ? { biography: preview.biography } : {}),
          ...(preview.wikipediaTitle != null ? { wikipediaTitle: preview.wikipediaTitle } : {}),
          wikidataId: preview.wikidataId,
          ...(sire ? { sire: sire.id } : {}),
          ...(dam ? { dam: dam.id } : {}),
        },
      })
      docsByWikidataId.set(preview.wikidataId, doc)
      created.push(preview.name)
    }

    return { success: true, data: { created, reused, skipped } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'The pedigree import could not be completed.' }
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
          slug: '',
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
          slug: '',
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

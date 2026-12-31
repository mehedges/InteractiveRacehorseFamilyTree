'use server'

import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import type { Horse } from '@/payload-types'
import { discoverHorseFamily, discoverHorseFamilyCandidates, discoverOffspringBatch, discoverBreedingPartners, fetchHorseCountry, fetchHorseParentIds, fetchHorsePreview, searchWikidataHorses, SECRETARIAT_IMPORT, type HorseImportPreview, type OffspringDiscoveryCursor, type PedigreeDirection } from '@/lib/racehorse-importer'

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



export async function backfillMissingCountries(page = 1): Promise<ActionResult<{ updated: string[]; unavailable: string[]; nextPage: number | null }>> {
  try {
    const { payload, user } = await getAdminContext()
    if (!Number.isInteger(page) || page < 1) throw new Error('The country-update page is invalid.')
    const result = await payload.find({
      collection: 'horses',
      where: { wikidataId: { exists: true } },
      limit: 8,
      page,
      depth: 0,
      overrideAccess: false,
      user: user as never,
    })
    const missing = result.docs.filter((horse) => !horse.country?.trim() && horse.wikidataId)
    const updated: string[] = []
    const unavailable: string[] = []
    for (let index = 0; index < missing.length; index += 2) {
      const group = missing.slice(index, index + 2)
      const countries = await Promise.all(group.map((horse) => fetchHorseCountry(horse.wikidataId!).catch(() => null)))
      for (let item = 0; item < group.length; item += 1) {
        const horse = group[item]
        const country = countries[item]
        if (!country) { unavailable.push(horse.name); continue }
        await payload.update({ collection: 'horses', id: horse.id, data: { country }, overrideAccess: false, user })
        updated.push(horse.name)
      }
    }
    return { success: true, data: { updated, unavailable, nextPage: result.hasNextPage ? page + 1 : null } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Missing country fields could not be filled.' }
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
    const candidates = await discoverHorseFamilyCandidates(rootId, direction, generations, maxHorses)
    const ids = candidates.map((item) => item.wikidataId)
    const existingResult = ids.length ? await payload.find({
      collection: 'horses',
      where: { wikidataId: { in: ids } },
      limit: 200,
      depth: 0,
      overrideAccess: false,
      user: user as never,
    }) : { docs: [] as Horse[] }
    const existingIds = new Set(existingResult.docs.map((doc) => doc.wikidataId).filter((id): id is string => Boolean(id)))
    const newCandidates = candidates.filter((item) => !existingIds.has(item.wikidataId))
    const data: Array<DiscoveredHorse & { existingId: null }> = []
    for (let index = 0; index < newCandidates.length; index += 3) {
      const group = newCandidates.slice(index, index + 3)
      const previews = await Promise.all(group.map(async (item) => {
        const role: HorseImportPreview['role'] = item.wikidataId === rootId ? 'main' :
          direction === 'ancestors' ? (item.generation === 1 ? 'sire' : 'ancestor') :
          direction === 'siblings' ? 'sibling' : 'offspring'
        const horse = await fetchHorsePreview(item.wikidataId, role).catch(() => null)
        return horse ? { horse, generation: item.generation, sireWikidataId: item.sireWikidataId, damWikidataId: item.damWikidataId, existingId: null as null } : null
      }))
      data.push(...previews.filter((item): item is NonNullable<typeof item> => item !== null))
    }
    return { success: true as const, data, skippedExistingCount: existingIds.size }
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : 'Pedigree discovery failed.' }
  }
}

export async function previewOffspringBatch(
  rootId: string,
  generations: number,
  cursor: OffspringDiscoveryCursor | null,
) {
  try {
    const { payload, user } = await getAdminContext()
    const batch = await discoverOffspringBatch(rootId, generations, cursor)
    const ids = batch.candidates.map((item) => item.wikidataId)
    const existingResult = ids.length ? await payload.find({
      collection: 'horses',
      where: { wikidataId: { in: ids } },
      limit: 100,
      depth: 0,
      overrideAccess: false,
      user: user as never,
    }) : { docs: [] as Horse[] }
    const existingIds = new Set(existingResult.docs.map((doc) => doc.wikidataId).filter((id): id is string => Boolean(id)))
    const newCandidates = batch.candidates.filter((item) => !existingIds.has(item.wikidataId))

    const horses: Array<{ horse: HorseImportPreview; generation: number; sireWikidataId: string | null; damWikidataId: string | null; existingId: null }> = []
    for (let index = 0; index < newCandidates.length; index += 3) {
      const group = newCandidates.slice(index, index + 3)
      const previews = await Promise.all(group.map(async (item) => {
        const horse = await fetchHorsePreview(item.wikidataId, 'offspring').catch(() => null)
        return horse ? { horse, generation: item.generation, sireWikidataId: item.sireWikidataId, damWikidataId: item.damWikidataId, existingId: null as null } : null
      }))
      horses.push(...previews.filter((item): item is NonNullable<typeof item> => item !== null))
    }

    return {
      success: true as const,
      data: {
        horses,
        skippedExistingCount: existingIds.size,
        scannedCount: batch.candidates.length,
        nextCursor: batch.nextCursor,
      },
    }
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : 'Offspring discovery failed.' }
  }
}

export async function previewBreedingPartners(
  rootId: string,
  partnerSex: 'Mare' | 'Stallion',
  offset: number,
) {
  try {
    const { payload, user } = await getAdminContext()
    const batch = await discoverBreedingPartners(rootId, partnerSex, offset, 50)
    const ids = batch.candidates.map((item) => item.wikidataId)
    const existingResult = ids.length ? await payload.find({
      collection: 'horses',
      where: { wikidataId: { in: ids } },
      limit: 100,
      depth: 0,
      overrideAccess: false,
      user: user as never,
    }) : { docs: [] as Horse[] }
    const existingIds = new Set(existingResult.docs.map((doc) => doc.wikidataId).filter((id): id is string => Boolean(id)))
    const newCandidates = batch.candidates.filter((item) => !existingIds.has(item.wikidataId))
    const horses: Array<{ horse: HorseImportPreview; generation: number; sireWikidataId: string | null; damWikidataId: string | null; existingId: null }> = []
    for (let index = 0; index < newCandidates.length; index += 3) {
      const group = newCandidates.slice(index, index + 3)
      const previews = await Promise.all(group.map(async (item) => {
        const horse = await fetchHorsePreview(item.wikidataId, 'mate', partnerSex).catch(() => null)
        return horse ? { horse, generation: 1, sireWikidataId: item.sireWikidataId, damWikidataId: item.damWikidataId, existingId: null as null } : null
      }))
      horses.push(...previews.filter((item): item is NonNullable<typeof item> => item !== null))
    }
    return {
      success: true as const,
      data: { horses, skippedExistingCount: existingIds.size, nextOffset: batch.nextOffset },
    }
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : 'Breeding-partner discovery failed.' }
  }
}

export async function importNewOffspring(
  selectedIds: string[],
): Promise<ActionResult<{ created: string[]; reused: string[]; skipped: string[] }>> {
  try {
    const { payload, user } = await getAdminContext()
    const ids = [...new Set(selectedIds)]
    if (!ids.length || ids.length > 10 || ids.some((id) => !/^Q\d+$/.test(id))) {
      throw new Error('Select between 1 and 10 valid horse records per import batch.')
    }

    const parentage = await fetchHorseParentIds(ids)
    const parentIds = [...new Set(Object.values(parentage).flatMap((parents) =>
      [parents.sireWikidataId, parents.damWikidataId].filter((id): id is string => Boolean(id)),
    ))]
    const lookupIds = [...new Set([...ids, ...parentIds])]
    const existingResult = await payload.find({
      collection: 'horses',
      where: { wikidataId: { in: lookupIds } },
      limit: 200,
      depth: 0,
      overrideAccess: false,
      user: user as never,
    })
    const docsByWikidataId = new Map<string, { id: string; name: string }>()
    for (const doc of existingResult.docs) {
      if (doc.wikidataId) docsByWikidataId.set(doc.wikidataId, doc)
    }

    const created: string[] = []
    const reused = ids.filter((id) => docsByWikidataId.has(id)).map((id) => docsByWikidataId.get(id)!.name)
    const skipped: string[] = []
    const newIds = ids.filter((id) => !docsByWikidataId.has(id))
    const previews: HorseImportPreview[] = []
    for (let index = 0; index < newIds.length; index += 4) {
      const group = newIds.slice(index, index + 4)
      const result = await Promise.all(group.map((id) => fetchHorsePreview(id, 'offspring')))
      previews.push(...result)
    }

    const pending = [...previews]
    const selected = new Set(newIds)
    while (pending.length) {
      let createdThisPass = 0
      for (let index = pending.length - 1; index >= 0; index--) {
        const preview = pending[index]
        const parents = parentage[preview.wikidataId]
        const sireId = parents?.sireWikidataId ?? null
        const damId = parents?.damWikidataId ?? null
        if ((sireId && selected.has(sireId) && !docsByWikidataId.has(sireId)) ||
            (damId && selected.has(damId) && !docsByWikidataId.has(damId))) continue

        const sire = sireId ? docsByWikidataId.get(sireId) : undefined
        const dam = damId ? docsByWikidataId.get(damId) : undefined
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
        pending.splice(index, 1)
        createdThisPass += 1
      }
      if (createdThisPass === 0) {
        throw new Error('Could not resolve parent dependencies among the selected horses. No further records were created in this pass.')
      }
    }

    return { success: true, data: { created, reused, skipped } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'The offspring import could not be completed.' }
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
    if (!Array.isArray(selectedIds) || selectedIds.length > 200 || selectedIds.some((id) => !/^Q\\d+$/.test(id))) {
      throw new Error('The selected horse list is invalid.')
    }
    const selected = new Set(selectedIds)
    const candidates = await discoverHorseFamilyCandidates(rootId, direction, generations, maxHorses)
    const ordered = [...candidates].sort((a, b) => direction === 'ancestors'
      ? b.generation - a.generation
      : a.generation - b.generation)
    const ids = ordered.map((item) => item.wikidataId)
    const existingResult = ids.length ? await payload.find({
      collection: 'horses',
      where: { wikidataId: { in: ids } },
      limit: 200,
      depth: 0,
      overrideAccess: false,
      user: user as never,
    }) : { docs: [] as Horse[] }

    const docsByWikidataId = new Map<string, { id: string }>()
    const existingNames = new Map<string, string>()
    for (const doc of existingResult.docs) {
      if (doc.wikidataId) {
        docsByWikidataId.set(doc.wikidataId, doc)
        existingNames.set(doc.wikidataId, doc.name)
      }
    }
    const created: string[] = []
    const reused = existingResult.docs.filter((doc) => selected.has(doc.wikidataId ?? '')).map((doc) => doc.name)
    const skipped: string[] = []
    const newSelected = ordered.filter((item) => selected.has(item.wikidataId) && !docsByWikidataId.has(item.wikidataId))

    for (const item of ordered) {
      if (docsByWikidataId.has(item.wikidataId)) {
        if (!selected.has(item.wikidataId)) skipped.push(existingNames.get(item.wikidataId) ?? item.wikidataId)
        continue
      }
      if (!selected.has(item.wikidataId)) {
        skipped.push(item.wikidataId)
        continue
      }
      const role: HorseImportPreview['role'] = item.wikidataId === rootId ? 'main' :
        direction === 'ancestors' ? (item.generation === 1 ? 'sire' : 'ancestor') :
        direction === 'siblings' ? 'sibling' : 'offspring'
      const preview = await fetchHorsePreview(item.wikidataId, role)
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
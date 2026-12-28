const WIKIDATA_API = 'https://www.wikidata.org/w/api.php'
const WIKIPEDIA_SUMMARY_API = 'https://en.wikipedia.org/api/rest_v1/page/summary'

type WikidataEntity = {
  id: string
  labels?: Record<string, { value: string }>
  claims?: Record<string, Array<{
    rank?: string
    mainsnak?: { datavalue?: { value?: unknown } }
  }>>
  sitelinks?: { enwiki?: { title?: string } }
}

export type HorseImportPreview = {
  wikidataId: string
  name: string
  foaled: number | null
  died: number | null
  sex: 'Stallion' | 'Mare' | 'Gelding' | null
  color: string | null
  country: string | null
  honor: string | null
  biography: string | null
  wikipediaTitle: string | null
  wikipediaUrl: string | null
  portraitUrl: string | null
  role: 'main' | 'sire' | 'dam'
}

const firstClaim = (entity: WikidataEntity, property: string): unknown => {
  const claims = entity.claims?.[property] ?? []
  const preferred = claims.find((claim) => claim.rank === 'preferred') ?? claims.find((claim) => claim.rank !== 'deprecated')
  return preferred?.mainsnak?.datavalue?.value
}

const entityId = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') return null
  const id = (value as { id?: unknown }).id
  return typeof id === 'string' ? id : null
}

const yearFromTime = (value: unknown): number | null => {
  if (!value || typeof value !== 'object') return null
  const time = (value as { time?: unknown }).time
  if (typeof time !== 'string') return null
  const match = time.match(/^[+]?(-?\d{1,6})-/)
  return match ? Number(match[1]) : null
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'ThoroughbredRegister/1.0 (racehorse family-tree importer)' },
    next: { revalidate: 86400 },
  })
  if (!response.ok) throw new Error(`Source request failed (${response.status}): ${url}`)
  return response.json() as Promise<T>
}

async function getLabels(ids: string[]): Promise<Record<string, string>> {
  const uniqueIds = [...new Set(ids.filter(Boolean))]
  if (!uniqueIds.length) return {}
  const url = new URL(WIKIDATA_API)
  url.search = new URLSearchParams({
    action: 'wbgetentities',
    ids: uniqueIds.join('|'),
    props: 'labels',
    languages: 'en',
    format: 'json',
    origin: '*',
  }).toString()
  const result = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(url.toString())
  return Object.fromEntries(
    Object.entries(result.entities ?? {}).map(([id, entity]) => [id, entity.labels?.en?.value ?? id]),
  )
}

export async function fetchHorsePreview(
  id: string,
  role: HorseImportPreview['role'],
  knownSex?: HorseImportPreview['sex'],
): Promise<HorseImportPreview> {
  const entityUrl = `https://www.wikidata.org/wiki/Special:EntityData/${encodeURIComponent(id)}.json`
  const entityResult = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(entityUrl)
  const entity = entityResult.entities?.[id]
  if (!entity) throw new Error(`Wikidata entity ${id} was not found.`)

  const title = entity.sitelinks?.enwiki?.title ?? null
  const summary = title
    ? await fetchJson<{
        extract?: string
        content_urls?: { desktop?: { page?: string } }
        originalimage?: { source?: string }
        thumbnail?: { source?: string }
      }>(`${WIKIPEDIA_SUMMARY_API}/${encodeURIComponent(title.replaceAll(' ', '_'))}`).catch(() => null)
    : null

  const colorId = entityId(firstClaim(entity, 'P462'))
  const countryId = entityId(firstClaim(entity, 'P17')) ?? entityId(firstClaim(entity, 'P495'))
  const sexId = entityId(firstClaim(entity, 'P21'))
  const awardIds = (entity.claims?.P166 ?? [])
    .map((claim) => entityId(claim.mainsnak?.datavalue?.value))
    .filter((value): value is string => Boolean(value))
  const labels = await getLabels([colorId ?? '', countryId ?? '', sexId ?? '', ...awardIds])

  let sex: HorseImportPreview['sex'] = knownSex ?? null
  if (!sex && sexId === 'Q6581072') sex = 'Mare'
  // Wikidata's male/female property does not distinguish a stallion from a gelding.
  // Leave male records unclassified unless their pedigree role establishes it.

  const honors = awardIds.map((awardId) => labels[awardId]).filter(Boolean)
  const foaled = yearFromTime(firstClaim(entity, 'P569'))
  const died = yearFromTime(firstClaim(entity, 'P570'))

  return {
    wikidataId: id,
    name: entity.labels?.en?.value ?? title ?? id,
    foaled,
    died,
    sex,
    color: colorId ? labels[colorId] ?? null : null,
    country: countryId ? labels[countryId] ?? null : null,
    honor: honors.length ? honors.join('; ') : null,
    biography: summary?.extract ?? null,
    wikipediaTitle: title,
    wikipediaUrl: summary?.content_urls?.desktop?.page ?? (title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}` : null),
    portraitUrl: summary?.originalimage?.source ?? summary?.thumbnail?.source ?? null,
    role,
  }
}

export const SECRETARIAT_IMPORT = {
  main: { id: 'Q1151926', sex: 'Stallion' as const, role: 'main' as const },
  sire: { id: 'Q4939078', sex: 'Stallion' as const, role: 'sire' as const },
  dam: { id: 'Q7560283', sex: 'Mare' as const, role: 'dam' as const },
}

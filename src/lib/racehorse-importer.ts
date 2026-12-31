const WIKIDATA_API = 'https://www.wikidata.org/w/api.php'
const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php'
const WIKIPEDIA_SUMMARY_API = 'https://en.wikipedia.org/api/rest_v1/page/summary'
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'

type WikidataEntity = {
  id: string
  labels?: Record<string, { value: string }>
  claims?: Record<string, Array<{ rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }>>
  sitelinks?: { enwiki?: { title?: string } }
}
type CommonsMetadataValue = { value?: string; hidden?: string }
type CommonsImageInfo = { url?: string; thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, CommonsMetadataValue> }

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
  portraitFileName: string | null
  portraitSourceUrl: string | null
  portraitCreator: string | null
  portraitCredit: string | null
  portraitLicense: string | null
  portraitLicenseUrl: string | null
  portraitAttributionRequired: boolean | null
  role: 'main' | 'sire' | 'dam' | 'ancestor' | 'offspring' | 'sibling' | 'mate'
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
const entityString = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null
const yearFromTime = (value: unknown): number | null => {
  if (!value || typeof value !== 'object') return null
  const time = (value as { time?: unknown }).time
  if (typeof time !== 'string') return null
  const match = time.match(/^[+]?(-?\d{1,6})-/)
  return match ? Number(match[1]) : null
}
const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

async function fetchJson<T>(url: string): Promise<T> {
  const maxAttempts = 4
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'ThoroughbredRegister/1.0 (racehorse family-tree importer; contact via project repository)',
        'Accept': 'application/json',
      },
      next: { revalidate: 86400 },
    })

    if (response.ok) return response.json() as Promise<T>

    if (response.status === 429 && attempt < maxAttempts - 1) {
      const retryAfter = response.headers.get('Retry-After')
      const retryAfterSeconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null
      const delay = retryAfterSeconds !== null
        ? Math.min(retryAfterSeconds * 1000, 15000)
        : Math.min(1200 * (2 ** attempt), 10000)
      await wait(delay)
      continue
    }

    if (response.status === 429) {
      throw new Error('Wikimedia is temporarily rate-limiting requests. Please wait about a minute, then load the next batch again.')
    }
    throw new Error('Source request failed (' + response.status + ') from ' + new URL(url).hostname + '.')
  }
  throw new Error('The source request could not be completed. Please try again shortly.')
}
function plainText(value?: string): string | null {
  if (!value) return null
  const text = value.replace(/<br\s*\/?\s*>/gi, ' ').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\s+/g, ' ').trim()
  return text || null
}
async function getLabels(ids: string[]): Promise<Record<string, string>> {
  const uniqueIds = [...new Set(ids.filter(Boolean))]
  const labels: Record<string, string> = {}
  // Smaller sequential batches reduce pressure on Wikidata during long imports.
  for (let index = 0; index < uniqueIds.length; index += 10) {
    const batch = uniqueIds.slice(index, index + 10)
    const url = new URL(WIKIDATA_API)
    url.search = new URLSearchParams({ action: 'wbgetentities', ids: batch.join('|'), props: 'labels', languages: 'en', format: 'json', origin: '*' }).toString()
    const result = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(url.toString())
    for (const [id, entity] of Object.entries(result.entities ?? {})) {
      labels[id] = entity.labels?.en?.value ?? id
    }
  }
  return labels
}
async function getWikipediaInfoboxColor(title: string | null): Promise<string | null> {
  if (!title) return null
  try {
    const url = new URL(WIKIPEDIA_API)
    url.search = new URLSearchParams({ action: 'parse', page: title, prop: 'wikitext', format: 'json', origin: '*' }).toString()
    const result = await fetchJson<{ parse?: { wikitext?: { '*'?: string } } }>(url.toString())
    const wikitext = result.parse?.wikitext?.['*'] ?? ''
    const match = wikitext.match(/^\s*\|\s*(?:coat|colour|color)\s*=\s*(.+)$/im)
    if (!match) return null
    const value = match[1].replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '').replace(/<ref[^>]*\/>/gi, '')
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\{\{[^{}]*\}\}/g, '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
    return value && value.length < 80 ? value : null
  } catch { return null }
}
async function getWikipediaInfoboxCountry(title: string | null): Promise<string | null> {
  if (!title) return null
  try {
    const url = new URL(WIKIPEDIA_API)
    url.search = new URLSearchParams({ action: 'parse', page: title, prop: 'wikitext', format: 'json', origin: '*' }).toString()
    const result = await fetchJson<{ parse?: { wikitext?: { '*'?: string } } }>(url.toString())
    const wikitext = result.parse?.wikitext?.['*'] ?? ''
    const match = wikitext.match(/^\s*\|\s*(?:country|country_of_origin|country of origin|nation)\s*=\s*(.+)$/im)
    if (!match) return null
    const value = match[1]
      .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
      .replace(/<ref[^>]*\/>/gi, '')
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\{\{[^{}]*\}\}/g, '')
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    return value && value.length < 100 ? value : null
  } catch {
    return null
  }
}

async function getCommonsPortrait(fileName: string | null) {
  if (!fileName) return {
    portraitUrl: null, portraitFileName: null, portraitSourceUrl: null, portraitCreator: null,
    portraitCredit: null, portraitLicense: null, portraitLicenseUrl: null, portraitAttributionRequired: null,
  }
  const normalizedName = fileName.replaceAll('_', ' ').replace(/^File:/i, '')
  const url = new URL(COMMONS_API)
  url.search = new URLSearchParams({
    action: 'query', titles: 'File:' + normalizedName, prop: 'imageinfo', iiprop: 'url|extmetadata',
    iiurlwidth: '640', format: 'json', origin: '*',
  }).toString()
  const fallbackSource = 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(normalizedName.replaceAll(' ', '_'))
  try {
    const result = await fetchJson<{ query?: { pages?: Record<string, { imageinfo?: CommonsImageInfo[] }> } }>(url.toString())
    const info = Object.values(result.query?.pages ?? {})[0]?.imageinfo?.[0]
    const metadata = info?.extmetadata ?? {}
    const meta = (key: string) => plainText(metadata[key]?.value)
    const required = meta('AttributionRequired')
    return {
      portraitUrl: info?.thumburl ?? info?.url ?? null,
      portraitFileName: normalizedName,
      portraitSourceUrl: info?.descriptionurl ?? fallbackSource,
      portraitCreator: meta('Artist'),
      portraitCredit: meta('Credit'),
      portraitLicense: meta('LicenseShortName'),
      portraitLicenseUrl: metadata.LicenseUrl?.value ?? null,
      portraitAttributionRequired: required === null ? null : /^(yes|true|1)$/i.test(required),
    }
  } catch {
    return {
      portraitUrl: null, portraitFileName: normalizedName, portraitSourceUrl: fallbackSource,
      portraitCreator: null, portraitCredit: null, portraitLicense: null, portraitLicenseUrl: null,
      portraitAttributionRequired: null,
    }
  }
}

export async function fetchHorseCountry(id: string): Promise<string | null> {
  if (!/^Q\d+$/.test(id)) throw new Error('The selected Wikidata ID is invalid.')
  const entityUrl = 'https://www.wikidata.org/wiki/Special:EntityData/' + encodeURIComponent(id) + '.json'
  const result = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(entityUrl)
  const entity = result.entities?.[id]
  if (!entity) return null
  const countryId = entityId(firstClaim(entity, 'P17')) ?? entityId(firstClaim(entity, 'P495')) ?? entityId(firstClaim(entity, 'P27'))
  const labels = await getLabels(countryId ? [countryId] : [])
  const title = entity.sitelinks?.enwiki?.title ?? null
  return (countryId ? labels[countryId] ?? null : null) ?? await getWikipediaInfoboxCountry(title)
}
export async function fetchHorsePreview(id: string, role: HorseImportPreview['role'], knownSex?: HorseImportPreview['sex']): Promise<HorseImportPreview> {
  const entityUrl = 'https://www.wikidata.org/wiki/Special:EntityData/' + encodeURIComponent(id) + '.json'
  const entityResult = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(entityUrl)
  const entity = entityResult.entities?.[id]
  if (!entity) throw new Error('Wikidata entity ' + id + ' was not found.')

  const title = entity.sitelinks?.enwiki?.title ?? null
  const summary = title ? await fetchJson<{ extract?: string; content_urls?: { desktop?: { page?: string } } }>(
    WIKIPEDIA_SUMMARY_API + '/' + encodeURIComponent(title.replaceAll(' ', '_')),
  ).catch(() => null) : null

  const colorId = entityId(firstClaim(entity, 'P462'))
  const countryId = entityId(firstClaim(entity, 'P17')) ?? entityId(firstClaim(entity, 'P495')) ?? entityId(firstClaim(entity, 'P27'))
  const sexId = entityId(firstClaim(entity, 'P21'))
  const commonsFileName = entityString(firstClaim(entity, 'P18'))
  const awardIds = (entity.claims?.P166 ?? []).map((claim) => entityId(claim.mainsnak?.datavalue?.value)).filter((value): value is string => Boolean(value))
  const labels = await getLabels([colorId ?? '', countryId ?? '', sexId ?? '', ...awardIds])

  let sex: HorseImportPreview['sex'] = knownSex ?? null
  if (!sex && sexId === 'Q6581072') sex = 'Mare'
  // Wikidata's male value (Q6581097) does not distinguish stallions from geldings.
  // Leave sex unknown unless a trusted caller supplies a specific classification.
  const honors = awardIds.map((awardId) => labels[awardId]).filter(Boolean)
  const foaled = yearFromTime(firstClaim(entity, 'P569'))
  const died = yearFromTime(firstClaim(entity, 'P570'))
  const color = (colorId ? labels[colorId] ?? null : null) ?? await getWikipediaInfoboxColor(title)
  const country = (countryId ? labels[countryId] ?? null : null) ?? await getWikipediaInfoboxCountry(title)
  const portrait = await getCommonsPortrait(commonsFileName)

  return {
    wikidataId: id,
    name: entity.labels?.en?.value ?? title ?? id,
    foaled, died, sex, color,
    country,
    honor: honors.length ? honors.join('; ') : null,
    biography: summary?.extract ?? null,
    wikipediaTitle: title,
    wikipediaUrl: summary?.content_urls?.desktop?.page ?? (title ? 'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replaceAll(' ', '_')) : null),
    ...portrait,
    role,
  }
}

export const SECRETARIAT_IMPORT = {
  main: { id: 'Q1151926', sex: 'Stallion' as const, role: 'main' as const },
  sire: { id: 'Q4939078', sex: 'Stallion' as const, role: 'sire' as const },
  dam: { id: 'Q7560283', sex: 'Mare' as const, role: 'dam' as const },
}


export type PedigreeDirection = 'ancestors' | 'offspring' | 'siblings' | 'mares' | 'stallions'
export type HorseSearchCandidate = { id: string; label: string; description: string }
export type DiscoveredHorse = {
  horse: HorseImportPreview
  generation: number
  sireWikidataId: string | null
  damWikidataId: string | null
}
type RawWikidataEntity = WikidataEntity

async function fetchEntities(ids: string[]): Promise<Record<string, RawWikidataEntity>> {
  const unique = [...new Set(ids)].filter(Boolean)
  const entities: Record<string, RawWikidataEntity> = {}
  // Use smaller sequential requests to avoid rate limits during multi-page discovery.
  for (let index = 0; index < unique.length; index += 10) {
    const batch = unique.slice(index, index + 10)
    const url = new URL(WIKIDATA_API)
    url.search = new URLSearchParams({
      action: 'wbgetentities', ids: batch.join('|'), props: 'labels|claims|sitelinks',
      languages: 'en', format: 'json', origin: '*',
    }).toString()
    const result = await fetchJson<{ entities?: Record<string, RawWikidataEntity> }>(url.toString())
    Object.assign(entities, result.entities ?? {})
  }
  return entities
}

function allClaimIds(entity: RawWikidataEntity, property: string): string[] {
  return (entity.claims?.[property] ?? [])
    .filter((claim) => claim.rank !== 'deprecated')
    .map((claim) => entityId(claim.mainsnak?.datavalue?.value))
    .filter((id): id is string => Boolean(id))
}

export async function fetchHorseParentIds(ids: string[]): Promise<Record<string, { sireWikidataId: string | null; damWikidataId: string | null }>> {
  const entities = await fetchEntities(ids)
  return Object.fromEntries(Object.entries(entities).map(([id, entity]) => [id, {
    sireWikidataId: allClaimIds(entity, 'P22')[0] ?? null,
    damWikidataId: allClaimIds(entity, 'P25')[0] ?? null,
  }]))
}

export async function discoverBreedingPartners(
  rootId: string,
  partnerSex: 'Mare' | 'Stallion',
  offset = 0,
  limit = 50,
): Promise<{ candidates: OffspringCandidate[]; nextOffset: number | null }> {
  if (!/^Q\d+$/.test(rootId)) throw new Error('The selected Wikidata ID is invalid.')
  if (!Number.isInteger(offset) || offset < 0) throw new Error('The breeding-partner page is invalid.')
  const partnerProperty = partnerSex === 'Mare' ? 'P25' : 'P22'
  const rootProperty = partnerSex === 'Mare' ? 'P22' : 'P25'
  // The parent properties themselves identify the partner's role:
  // P25 is the mother (mare) and P22 is the father (stallion).
  // Avoid requiring P21/P31 classifications: Wikidata often omits those
  // statements for otherwise valid racehorses.
  const query = 'SELECT DISTINCT ?partner WHERE { ?child wdt:' + rootProperty + ' wd:' + rootId +
    ' ; wdt:' + partnerProperty + ' ?partner . } ORDER BY ?partner LIMIT ' + limit + ' OFFSET ' + offset
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({ query, format: 'json' }).toString()
  const result = await fetchJson<{ results?: { bindings?: Array<{ partner?: { value: string } }> } }>(url.toString())
  const ids = (result.results?.bindings ?? []).flatMap((binding) => {
    const id = binding.partner?.value.split('/').pop()
    return id && /^Q\d+$/.test(id) && id !== rootId ? [id] : []
  })
  const entities = await fetchEntities(ids)
  const candidates = ids.flatMap((id) => {
    const entity = entities[id]
    if (!entity) return []
    return [{
      wikidataId: id,
      generation: 1,
      sireWikidataId: allClaimIds(entity, 'P22')[0] ?? null,
      damWikidataId: allClaimIds(entity, 'P25')[0] ?? null,
    }]
  })
  return { candidates, nextOffset: ids.length === limit ? offset + ids.length : null }
}

export async function searchWikidataHorses(query: string): Promise<HorseSearchCandidate[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2 || trimmed.length > 100) throw new Error('Enter at least two characters to search.')
  const url = new URL(WIKIDATA_API)
  url.search = new URLSearchParams({
    action: 'wbsearchentities', search: trimmed, language: 'en', uselang: 'en',
    type: 'item', limit: '10', format: 'json', origin: '*',
  }).toString()
  const result = await fetchJson<{ search?: Array<{ id: string; label?: string; description?: string }> }>(url.toString())
  return (result.search ?? []).map((item) => ({
    id: item.id,
    label: item.label ?? item.id,
    description: item.description ?? 'No description supplied by Wikidata',
  }))
}

export type OffspringDiscoveryCursor = {
  generation: number
  offset: number
  frontier: string[]
  nextFrontier: string[]
  seen: string[]
}

export type OffspringCandidate = {
  wikidataId: string
  generation: number
  sireWikidataId: string | null
  damWikidataId: string | null
}

async function findOffspringPage(parentIds: string[], offset: number, limit = 10): Promise<string[]> {
  if (!parentIds.length) return []
  const values = parentIds.map((id) => 'wd:' + id).join(' ')
  const query = 'SELECT DISTINCT ?child WHERE { VALUES ?parent { ' + values +
    ' } ?child wdt:P22|wdt:P25 ?parent . ?child wdt:P31/wdt:P279* wd:Q726 . } ORDER BY ?child LIMIT ' + limit + ' OFFSET ' + offset
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({ query, format: 'json' }).toString()
  const result = await fetchJson<{ results?: { bindings?: Array<{ child?: { value: string } }> } }>(url.toString())
  return (result.results?.bindings ?? []).flatMap((binding) => {
    const id = binding.child?.value.split('/').pop()
    return id && /^Q\d+$/.test(id) ? [id] : []
  })
}

/**
 * Returns one page of lightweight offspring candidates. Detailed Wikipedia and
 * Commons lookups are intentionally deferred until the caller has excluded
 * horses already present in the CMS.
 */
export async function discoverOffspringBatch(
  rootId: string,
  generations: number,
  cursor?: OffspringDiscoveryCursor | null,
): Promise<{ candidates: OffspringCandidate[]; nextCursor: OffspringDiscoveryCursor | null }> {
  if (!/^Q\d+$/.test(rootId)) throw new Error('The selected Wikidata ID is invalid.')
  if (!Number.isInteger(generations) || generations < 1 || generations > 6) throw new Error('Choose between 1 and 6 generations.')

  let state: OffspringDiscoveryCursor = cursor ? {
    generation: cursor.generation,
    offset: cursor.offset,
    frontier: [...cursor.frontier],
    nextFrontier: [...cursor.nextFrontier],
    seen: [...cursor.seen],
  } : { generation: 1, offset: 0, frontier: [rootId], nextFrontier: [], seen: [rootId] }

  if (!Number.isInteger(state.generation) || state.generation < 1 || state.generation > generations ||
      !Number.isInteger(state.offset) || state.offset < 0 ||
      [...state.frontier, ...state.nextFrontier, ...state.seen].some((id) => !/^Q\d+$/.test(id))) {
    throw new Error('The discovery cursor is invalid. Start a new discovery.')
  }

  while (state.generation <= generations) {
    const ids = await findOffspringPage(state.frontier, state.offset, 50)
    if (ids.length === 0) {
      if (state.generation >= generations || state.nextFrontier.length === 0) {
        return { candidates: [], nextCursor: null }
      }
      state = {
        generation: state.generation + 1,
        offset: 0,
        frontier: [...new Set(state.nextFrontier)],
        nextFrontier: [],
        seen: state.seen,
      }
      continue
    }

    state.offset += ids.length
    const entities = await fetchEntities(ids)
    const candidates: OffspringCandidate[] = []
    for (const id of ids) {
      if (state.seen.includes(id)) continue
      state.seen.push(id)
      const entity = entities[id]
      if (!entity) continue
      const sireWikidataId = allClaimIds(entity, 'P22')[0] ?? null
      const damWikidataId = allClaimIds(entity, 'P25')[0] ?? null
      candidates.push({ wikidataId: id, generation: state.generation, sireWikidataId, damWikidataId })
      if (state.generation < generations) state.nextFrontier.push(id)
    }

    // A short page means this generation is exhausted; the next request can
    // begin at the following generation without making an extra empty query.
    if (ids.length < 50) {
      if (state.generation >= generations || state.nextFrontier.length === 0) {
        return { candidates, nextCursor: null }
      }
      state = {
        generation: state.generation + 1,
        offset: 0,
        frontier: [...new Set(state.nextFrontier)],
        nextFrontier: [],
        seen: state.seen,
      }
    }

    return { candidates, nextCursor: state.generation <= generations ? state : null }
  }
  return { candidates: [], nextCursor: null }
}

async function findOffspring(parentIds: string[]): Promise<Array<{ childId: string; parentId: string }>> {
  if (!parentIds.length) return []
  const values = parentIds.map((id) => 'wd:' + id).join(' ')
  const query = 'SELECT DISTINCT ?child ?parent WHERE { VALUES ?parent { ' + values +
    ' } ?child wdt:P22|wdt:P25 ?parent . ?child wdt:P31/wdt:P279* wd:Q726 . } LIMIT 1000'
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({ query, format: 'json' }).toString()
  const result = await fetchJson<{ results?: { bindings?: Array<{ child?: { value: string }; parent?: { value: string } }> } }>(url.toString())
  return (result.results?.bindings ?? []).flatMap((binding) => {
    const childId = binding.child?.value.split('/').pop()
    const parentId = binding.parent?.value.split('/').pop()
    return childId && parentId ? [{ childId, parentId }] : []
  })
}

export type DiscoveredHorseCandidate = {
  wikidataId: string
  generation: number
  sireWikidataId: string | null
  damWikidataId: string | null
}

/**
 * Discover family relationships using lightweight Wikidata claims only.
 * Callers can check CMS Wikidata IDs before requesting expensive previews.
 */
export async function discoverHorseFamilyCandidates(
  rootId: string,
  direction: PedigreeDirection,
  generations: number,
  maxHorses: number,
): Promise<DiscoveredHorseCandidate[]> {
  if (!/^Q\\d+$/.test(rootId)) throw new Error('The selected Wikidata ID is invalid.')
  if (!Number.isInteger(generations) || generations < 1 || generations > 6) throw new Error('Choose between 1 and 6 generations.')
  if (!Number.isInteger(maxHorses) || maxHorses < 2 || maxHorses > 200) throw new Error('The maximum horse count must be between 2 and 200.')

  const records = new Map<string, { generation: number; sireId: string | null; damId: string | null }>()
  records.set(rootId, { generation: 0, sireId: null, damId: null })
  let frontier = [rootId]

  for (let generation = 1; generation <= generations && frontier.length && records.size < maxHorses; generation++) {
    if (direction === 'ancestors') {
      const entities = await fetchEntities(frontier)
      const next: string[] = []
      for (const id of frontier) {
        const entity = entities[id]
        if (!entity) continue
        const sireId = allClaimIds(entity, 'P22')[0] ?? null
        const damId = allClaimIds(entity, 'P25')[0] ?? null
        const current = records.get(id)
        if (current) { current.sireId = sireId; current.damId = damId }
        for (const parentId of [sireId, damId]) {
          if (!parentId || records.has(parentId) || records.size >= maxHorses) continue
          records.set(parentId, { generation, sireId: null, damId: null })
          next.push(parentId)
        }
      }
      frontier = next
    } else {
      let parentIds = frontier
      if (direction === 'siblings' && generation === 1) {
        const rootEntity = (await fetchEntities([rootId]))[rootId]
        if (!rootEntity) throw new Error('The selected horse could not be loaded from Wikidata.')
        parentIds = [...new Set([...allClaimIds(rootEntity, 'P22'), ...allClaimIds(rootEntity, 'P25')])]
      }
      if (direction === 'siblings' && generation > 1) break
      const children = await findOffspring(parentIds)
      const next = [...new Set(children.map((item) => item.childId))].filter((id) => direction !== 'siblings' || id !== rootId)
      const available = next.filter((id) => !records.has(id)).slice(0, Math.max(0, maxHorses - records.size))
      const childEntities = await fetchEntities(available)
      for (const childId of available) {
        const entity = childEntities[childId]
        if (!entity) continue
        records.set(childId, {
          generation,
          sireId: allClaimIds(entity, 'P22')[0] ?? null,
          damId: allClaimIds(entity, 'P25')[0] ?? null,
        })
      }
      frontier = available
    }
  }

  return [...records.entries()].map(([wikidataId, record]) => ({
    wikidataId,
    generation: record.generation,
    sireWikidataId: record.sireId,
    damWikidataId: record.damId,
  })).sort((a, b) => direction === 'ancestors'
    ? b.generation - a.generation
    : a.generation - b.generation)
}

/** Backwards-compatible full-preview helper for callers that need every horse. */
export async function discoverHorseFamily(
  rootId: string,
  direction: PedigreeDirection,
  generations: number,
  maxHorses: number,
): Promise<DiscoveredHorse[]> {
  const candidates = await discoverHorseFamilyCandidates(rootId, direction, generations, maxHorses)
  const previews: DiscoveredHorse[] = []
  for (let index = 0; index < candidates.length; index += 4) {
    const batch = candidates.slice(index, index + 4)
    const batchPreviews = await Promise.all(batch.map(async (item) => {
      const role: HorseImportPreview['role'] = item.wikidataId === rootId ? 'main' :
        direction === 'ancestors' ? (item.generation === 1 ? 'sire' : 'ancestor') :
        direction === 'siblings' ? 'sibling' : 'offspring'
      const horse = await fetchHorsePreview(item.wikidataId, role).catch(() => null)
      return horse ? { horse, generation: item.generation, sireWikidataId: item.sireWikidataId, damWikidataId: item.damWikidataId } : null
    }))
    previews.push(...batchPreviews.filter((item): item is DiscoveredHorse => item !== null))
  }
  return previews.sort((a, b) => direction === 'ancestors'
    ? b.generation - a.generation || a.horse.name.localeCompare(b.horse.name)
    : a.generation - b.generation || a.horse.name.localeCompare(b.horse.name))
}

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
const entityString = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null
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
  if (!response.ok) throw new Error('Source request failed (' + response.status + '): ' + url)
  return response.json() as Promise<T>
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
  if (!uniqueIds.length) return {}
  const url = new URL(WIKIDATA_API)
  url.search = new URLSearchParams({ action: 'wbgetentities', ids: uniqueIds.join('|'), props: 'labels', languages: 'en', format: 'json', origin: '*' }).toString()
  const result = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(url.toString())
  return Object.fromEntries(Object.entries(result.entities ?? {}).map(([id, entity]) => [id, entity.labels?.en?.value ?? id]))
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
  const countryId = entityId(firstClaim(entity, 'P17')) ?? entityId(firstClaim(entity, 'P495'))
  const sexId = entityId(firstClaim(entity, 'P21'))
  const commonsFileName = entityString(firstClaim(entity, 'P18'))
  const awardIds = (entity.claims?.P166 ?? []).map((claim) => entityId(claim.mainsnak?.datavalue?.value)).filter((value): value is string => Boolean(value))
  const labels = await getLabels([colorId ?? '', countryId ?? '', sexId ?? '', ...awardIds])

  let sex: HorseImportPreview['sex'] = knownSex ?? null
  if (!sex && sexId === 'Q6581072') sex = 'Mare'
  const honors = awardIds.map((awardId) => labels[awardId]).filter(Boolean)
  const foaled = yearFromTime(firstClaim(entity, 'P569'))
  const died = yearFromTime(firstClaim(entity, 'P570'))
  const color = (colorId ? labels[colorId] ?? null : null) ?? await getWikipediaInfoboxColor(title)
  const portrait = await getCommonsPortrait(commonsFileName)

  return {
    wikidataId: id,
    name: entity.labels?.en?.value ?? title ?? id,
    foaled, died, sex, color,
    country: countryId ? labels[countryId] ?? null : null,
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

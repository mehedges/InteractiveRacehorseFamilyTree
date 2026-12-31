'use client'

import { useState, useTransition } from 'react'
import { backfillMissingCountries, importHorseFamily, importNewOffspring, previewBreedingPartners, previewHorseFamily, previewOffspringBatch, searchHorses } from './actions'
import type { DiscoveredHorse, OffspringDiscoveryCursor, PedigreeDirection } from '@/lib/racehorse-importer'

export default function HorseImporterClient() {
  const [discoveryMessage, setDiscoveryMessage] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [query, setQuery] = useState('')
  const [candidates, setCandidates] = useState<Array<{ id: string; label: string; description: string }>>([])
  const [rootHorse, setRootHorse] = useState<{ id: string; label: string } | null>(null)
  const [direction, setDirection] = useState<PedigreeDirection>('ancestors')
  const [generations, setGenerations] = useState(3)
  const [maxHorses, setMaxHorses] = useState(50)
  const [discovery, setDiscovery] = useState<Array<DiscoveredHorse & { existingId: string | null }> | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [offspringCursor, setOffspringCursor] = useState<OffspringDiscoveryCursor | null>(null)
  const [skippedExistingCount, setSkippedExistingCount] = useState(0)
  const [partnerOffset, setPartnerOffset] = useState(0)
  const [ancestorHasMore, setAncestorHasMore] = useState(true)
  const [countryBackfillPage, setCountryBackfillPage] = useState(1)
  const [countryBackfillHasMore, setCountryBackfillHasMore] = useState(true)


  const handleCountryBackfill = () => {
    setDiscoveryMessage(null)
    startTransition(async () => {
      const result = await backfillMissingCountries(countryBackfillPage)
      if (result.success) { setCountryBackfillPage(result.data.nextPage ?? countryBackfillPage); setCountryBackfillHasMore(result.data.nextPage !== null); setDiscoveryMessage('Batch complete. Updated ' + result.data.updated.length + ' horses. Click again for the next batch.') }
      else setDiscoveryMessage(result.error)
    })
  }

  const handleSearch = () => {
    setDiscoveryMessage(null)
    startTransition(async () => {
      const result = await searchHorses(query)
      if (result.success) {
        setCandidates(result.data)
        setRootHorse(null)
        setDiscovery(null)
      } else setDiscoveryMessage(result.error)
    })
  }
  const handleFamilyPreview = () => {
    if (!rootHorse) return
    setDiscoveryMessage(null)
    setDiscovery(null)
    setSelectedIds([])
    setOffspringCursor(null)
    setSkippedExistingCount(0)
    setPartnerOffset(0)
    setAncestorHasMore(true)
    startTransition(async () => {
      if (direction === 'offspring') {
        const result = await previewOffspringBatch(rootHorse.id, generations, null)
        if (result.success) {
          setDiscovery(result.data.horses)
          setOffspringCursor(result.data.nextCursor)
          setSkippedExistingCount(result.data.skippedExistingCount)
          setSelectedIds(result.data.horses.map((item) => item.horse.wikidataId))
          setDiscoveryMessage(result.data.horses.length === 0
            ? 'No new horses in this batch. Skipped ' + result.data.skippedExistingCount + ' horses already in the CMS.'
            : 'Found ' + result.data.horses.length + ' new horses. Skipped ' + result.data.skippedExistingCount + ' already in the CMS.')
        } else setDiscoveryMessage(result.error)
      } else if (direction === 'mares' || direction === 'stallions') {
        const result = await previewBreedingPartners(rootHorse.id, direction === 'mares' ? 'Mare' : 'Stallion', 0)
        if (result.success) {
          setDiscovery(result.data.horses)
          setPartnerOffset(result.data.nextOffset ?? 0)
          setSkippedExistingCount(result.data.skippedExistingCount)
          setSelectedIds(result.data.horses.map((item) => item.horse.wikidataId))
          setDiscoveryMessage('Found ' + result.data.horses.length + ' new documented breeding partners. Skipped ' + result.data.skippedExistingCount + ' already in the CMS. Partners are inferred from recorded offspring, not a complete breeding ledger.')
        } else setDiscoveryMessage(result.error)
      } else {
        const result = await previewHorseFamily(rootHorse.id, direction, generations, maxHorses)
        if (result.success) {
          setDiscovery(result.data)
          setAncestorHasMore(true)
          setSkippedExistingCount(result.skippedExistingCount)
          setSelectedIds(result.data.map((item) => item.horse.wikidataId))
          setDiscoveryMessage(result.data.length === 0
            ? 'No new ancestors found. Skipped ' + result.skippedExistingCount + ' horses already in the CMS.'
            : 'Found ' + result.data.length + ' new ancestors. Skipped ' + result.skippedExistingCount + ' already in the CMS.')
        } else setDiscoveryMessage(result.error)
      }
    })
  }

  const handleLoadMore = () => {
    if (!rootHorse || (direction === 'offspring' && !offspringCursor) || ((direction === 'mares' || direction === 'stallions') && partnerOffset <= 0)) return
    setDiscoveryMessage(null)
    startTransition(async () => {
      if (direction === 'mares' || direction === 'stallions') {
        const result = await previewBreedingPartners(rootHorse.id, direction === 'mares' ? 'Mare' : 'Stallion', partnerOffset)
        if (result.success) {
          setDiscovery((current) => [...(current ?? []), ...result.data.horses])
          setPartnerOffset(result.data.nextOffset ?? 0)
          setSkippedExistingCount((count) => count + result.data.skippedExistingCount)
          setSelectedIds((current) => [...new Set([...current, ...result.data.horses.map((item) => item.horse.wikidataId)])])
          setDiscoveryMessage('Loaded ' + result.data.horses.length + ' additional documented breeding partners; skipped ' + result.data.skippedExistingCount + ' already in the CMS.')
        } else setDiscoveryMessage(result.error)
        return
      }
      if (direction === 'ancestors') {
        const nextLimit = Math.min(maxHorses + 50, 200)
        if (nextLimit === maxHorses) return
        const result = await previewHorseFamily(rootHorse.id, direction, generations, nextLimit)
        if (result.success) {
          setDiscovery(result.data)
          setMaxHorses(nextLimit)
          setAncestorHasMore(result.data.length > (discovery?.length ?? 0))
          setSelectedIds((current) => [...new Set([...current, ...result.data.map((item) => item.horse.wikidataId)])])
          setDiscoveryMessage('Expanded ancestor discovery to ' + nextLimit + ' total horses. ' + result.data.length + ' records are available to review.')
        } else setDiscoveryMessage(result.error)
        return
      }
      const result = await previewOffspringBatch(rootHorse.id, generations, offspringCursor)
      if (result.success) {
        setDiscovery((current) => [...(current ?? []), ...result.data.horses])
        setOffspringCursor(result.data.nextCursor)
        setSkippedExistingCount((count) => count + result.data.skippedExistingCount)
        setDiscoveryMessage(result.data.horses.length === 0
          ? 'This batch contained no new horses. Skipped ' + result.data.skippedExistingCount + ' already in the CMS.'
          : 'Added ' + result.data.horses.length + ' new horses. Skipped ' + result.data.skippedExistingCount + ' already in the CMS.')
        setSelectedIds((current) => [...new Set([...current, ...result.data.horses.map((item) => item.horse.wikidataId)])])
      } else setDiscoveryMessage(result.error)
    })
  }
  const handleFamilyImport = () => {
    if (!rootHorse || !discovery || selectedIds.length === 0) return
    setDiscoveryMessage(null)
    startTransition(async () => {
      if (direction === 'offspring' || direction === 'mares' || direction === 'stallions') {
        const created: string[] = []
        const reused: string[] = []
        for (let index = 0; index < selectedIds.length; index += 10) {
          const result = await importNewOffspring(selectedIds.slice(index, index + 10))
          if (!result.success) {
            setDiscoveryMessage('Imported ' + created.length + ' horses before an error: ' + result.error)
            return
          }
          created.push(...result.data.created)
          reused.push(...result.data.reused)
        }
        setDiscoveryMessage('Import complete. Created: ' + (created.join(', ') || 'none') +
          '. Already in CMS: ' + (reused.join(', ') || 'none') + '.')
        setDiscovery([])
        setSelectedIds([])
      } else {
        const result = await importHorseFamily(rootHorse.id, direction, generations, maxHorses, selectedIds)
        if (result.success) {
          setDiscoveryMessage('Family import complete. Created: ' + (result.data.created.join(', ') || 'none') +
            '. Reused existing records: ' + (result.data.reused.join(', ') || 'none') +
            '. Not imported: ' + (result.data.skipped.join(', ') || 'none') + '.')
          const refreshed = await previewHorseFamily(rootHorse.id, direction, generations, maxHorses)
          if (refreshed.success) setDiscovery(refreshed.data)
        } else setDiscoveryMessage(result.error)
      }
    })
  }



  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <div className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-700">The Thoroughbred Register</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950">Racehorse data importer</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-600">
          Stage 2: retrieve horse details and Wikimedia Commons portrait candidates. Review image credits and licenses before storing any image in the CMS.
        </p>
        <button type="button" onClick={handleCountryBackfill} disabled={isPending || !countryBackfillHasMore} className="mt-4 rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-800 disabled:opacity-50">
          {isPending ? 'Checking countries…' : 'Fill missing countries (next batch of 8)'}
        </button>
      </div>

      <section className="mb-8 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-700">General discovery</p>
          <h2 className="mt-2 text-xl font-semibold text-zinc-950">Find any horse and expand its family</h2>
          <p className="mt-2 text-sm leading-6 text-zinc-600">Search Wikidata, then discover ancestors, offspring, or documented breeding partners. Review the results before importing selected records.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') handleSearch() }} placeholder="Search for a horse, e.g. Northern Dancer" className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 py-2.5 text-sm" />
          <button type="button" onClick={handleSearch} disabled={isPending || query.trim().length < 2} className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">Search Wikidata</button>
        </div>
        {candidates.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="text-sm font-semibold text-zinc-800">Search results — select the correct horse</p>
            {candidates.map((candidate) => (
              <button key={candidate.id} type="button" onClick={() => { setRootHorse({ id: candidate.id, label: candidate.label }); setCandidates([]); setDiscovery(null) }} className="block w-full rounded-lg border border-zinc-200 p-3 text-left hover:border-amber-600 hover:bg-amber-50">
                <span className="block font-semibold text-zinc-900">{candidate.label}</span>
                <span className="mt-1 block text-xs text-zinc-500">{candidate.description} · {candidate.id}</span>
              </button>
            ))}
          </div>
        )}
        {rootHorse && (
          <div className="mt-5 rounded-xl bg-stone-50 p-4">
            <p className="text-sm font-semibold text-zinc-900">Selected horse: {rootHorse.label}</p>
            <p className="mt-1 text-xs text-zinc-500">{rootHorse.id} · Verify this is the correct horse before continuing.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="text-sm">Relationship direction
                <select value={direction} onChange={(event) => { setDirection(event.target.value as PedigreeDirection); setDiscovery(null); setOffspringCursor(null); setPartnerOffset(0); setAncestorHasMore(true); setSelectedIds([]) }} className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2">
                  <option value="ancestors">Ancestors</option>
                  <option value="offspring">Offspring</option>
                  <option value="mares">Mares (mates of a stallion)</option>
                  <option value="stallions">Stallions (mates of a mare)</option>
                </select>
              </label>
              <label className="text-sm">Generations
                <select value={generations} onChange={(event) => { setGenerations(Number(event.target.value)); setDiscovery(null); setOffspringCursor(null); setSelectedIds([]) }} className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2">
                  {[1,2,3,4,5,6].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              {direction === 'offspring' || direction === 'mares' || direction === 'stallions' || direction === 'ancestors' ? (
                <div className="text-sm">Batch size
                  <p className="mt-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-700">Up to 50 candidates per load</p>
                </div>
              ) : (
                <label className="text-sm">Maximum horses
                  <select value={maxHorses} onChange={(event) => { setMaxHorses(Number(event.target.value)); setAncestorHasMore(true); setDiscovery(null) }} className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2">
                    {[10,20,30,40,50].map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
              )}
            </div>
            <button type="button" onClick={handleFamilyPreview} disabled={isPending} className="mt-4 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{isPending ? 'Discovering…' : 'Discover family'}</button>
          </div>
        )}
        {discoveryMessage && <p role="status" className="mt-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{discoveryMessage}</p>}
        {discovery && (
          <div className="mt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-zinc-900">{direction === 'offspring' || direction === 'mares' || direction === 'stallions' ? discovery.length + ' new horses found' : discovery.length + ' horses discovered'}</h3>
              <button type="button" onClick={() => setSelectedIds(discovery.map((item) => item.horse.wikidataId))} className="text-sm text-amber-800 underline">Select all</button>
            </div>
            <p className="text-xs leading-5 text-zinc-500">Check the records you want to import. {direction === 'offspring' || direction === 'mares' || direction === 'stallions' || direction === 'ancestors' ? 'Horses already in your CMS are skipped before detailed previews are retrieved.' : 'Existing CMS records will be reused and their populated fields and relationships will not be overwritten.'}</p>
            {discovery.map((item) => (
              <label key={item.horse.wikidataId} className="flex cursor-pointer gap-3 rounded-lg border border-zinc-200 p-3">
                <input type="checkbox" checked={selectedIds.includes(item.horse.wikidataId)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, item.horse.wikidataId] : current.filter((id) => id !== item.horse.wikidataId))} className="mt-1"/>
                {item.horse.portraitUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.horse.portraitUrl} alt="" className="h-16 w-14 rounded object-cover"/>
                ) : <div className="h-16 w-14 rounded bg-stone-100"/>}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-semibold text-zinc-900">{item.horse.name}
                    {item.existingId && <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">Already in CMS</span>}
                  </span>
                  <span className="mt-1 block text-xs text-zinc-500">Generation {item.generation} · {item.horse.foaled ?? 'Unknown foaling year'}{item.horse.died ? '–' + item.horse.died : ''} · {item.horse.color ?? 'Color unknown'} · {item.horse.country ?? 'Country unknown'} · {item.horse.wikidataId}</span>
                  <span className="mt-1 block text-xs text-zinc-500">Sire: {item.sireWikidataId ?? 'Unknown'} · Dam: {item.damWikidataId ?? 'Unknown'}</span>
                  {item.horse.portraitSourceUrl && <a href={item.horse.portraitSourceUrl} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className="mt-1 inline-block text-xs text-amber-800 underline">Review image source and license</a>}
                </span>
              </label>
            ))}
            <div className="rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-950">Images remain preview-only. Import creates horse records and known parent relationships, but does not download images or create Media records. Offspring and breeding-partner discovery depend on documented Wikidata parentage; breeding partners are inferred from known offspring and do not represent every recorded mating.</div>
            {((direction === 'offspring' && offspringCursor) || ((direction === 'mares' || direction === 'stallions') && partnerOffset > 0) || (direction === 'ancestors' && ancestorHasMore && maxHorses < 200)) && <button type="button" onClick={handleLoadMore} disabled={isPending} className="w-full rounded-lg border border-zinc-300 px-4 py-3 text-sm font-medium text-zinc-900 disabled:opacity-50">{isPending ? 'Loading…' : direction === 'ancestors' ? 'Load next batch of up to 50 ancestors' : direction === 'mares' ? 'Load next batch of up to 50 mares' : direction === 'stallions' ? 'Load next batch of up to 50 stallions' : 'Load next batch of up to 50 offspring'}</button>}
            {(direction === 'offspring' || direction === 'mares' || direction === 'stallions' || direction === 'ancestors') && <p className="text-xs text-zinc-500">Skipped {skippedExistingCount} horses already in the CMS so far.</p>}
            <button type="button" onClick={handleFamilyImport} disabled={isPending || selectedIds.length === 0} className="w-full rounded-lg bg-amber-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{isPending ? 'Importing…' : 'Import selected horses into CMS (' + selectedIds.length + ')'}</button>
          </div>
        )}
      </section>

      <p className="mt-6 text-xs leading-5 text-zinc-500">
        Enrichment only fills blank text/date/sex fields; it never overwrites populated values. Import creates missing horse records only. Portrait images remain preview-only until their licenses and attribution are reviewed.
      </p>
    </main>
  )
}
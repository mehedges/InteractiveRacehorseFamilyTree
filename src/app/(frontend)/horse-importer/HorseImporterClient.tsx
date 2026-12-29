'use client'

import { useState, useTransition } from 'react'
import { enrichExistingSecretariat, importHorseFamily, importSecretariat, previewHorseFamily, previewSecretariat, searchHorses } from './actions'
import type { DiscoveredHorse, HorseImportPreview, PedigreeDirection } from '@/lib/racehorse-importer'

export default function HorseImporterClient() {
  const [horses, setHorses] = useState<HorseImportPreview[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [discoveryMessage, setDiscoveryMessage] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [query, setQuery] = useState('')
  const [candidates, setCandidates] = useState<Array<{ id: string; label: string; description: string }>>([])
  const [rootHorse, setRootHorse] = useState<{ id: string; label: string } | null>(null)
  const [direction, setDirection] = useState<PedigreeDirection>('ancestors')
  const [generations, setGenerations] = useState(3)
  const [maxHorses, setMaxHorses] = useState(30)
  const [discovery, setDiscovery] = useState<Array<DiscoveredHorse & { existingId: string | null }> | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])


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
    startTransition(async () => {
      const result = await previewHorseFamily(rootHorse.id, direction, generations, maxHorses)
      if (result.success) {
        setDiscovery(result.data)
        setSelectedIds(result.data.map((item) => item.horse.wikidataId))
      } else setDiscoveryMessage(result.error)
    })
  }
  const handleFamilyImport = () => {
    if (!rootHorse || !discovery) return
    setDiscoveryMessage(null)
    startTransition(async () => {
      const result = await importHorseFamily(rootHorse.id, direction, generations, maxHorses, selectedIds)
      if (result.success) {
        setDiscoveryMessage('Family import complete. Created: ' + (result.data.created.join(', ') || 'none') +
          '. Reused existing records: ' + (result.data.reused.join(', ') || 'none') +
          '. Not imported: ' + (result.data.skipped.join(', ') || 'none') + '.')
        setMessage(null)
        const refreshed = await previewHorseFamily(rootHorse.id, direction, generations, maxHorses)
        if (refreshed.success) setDiscovery(refreshed.data)
      } else setMessage(result.error)
    })
  }

  const handlePreview = () => {
    setMessage(null)
    startTransition(async () => {
      const result = await previewSecretariat()
      if (result.success) setHorses(result.data)
      else setMessage(result.error)
    })
  }
  const handleEnrich = () => {
    setMessage(null)
    startTransition(async () => {
      const result = await enrichExistingSecretariat()
      if (result.success) {
        const data = result.data
        setMessage('Missing fields filled for: ' + (data.updated.join(', ') || 'none') +
          '. Already complete: ' + (data.unchanged.join(', ') || 'none') +
          '. Not found in CMS: ' + (data.notFound.join(', ') || 'none') + '.')
      } else setMessage(result.error)
    })
  }
  const handleImport = () => {
    setMessage(null)
    startTransition(async () => {
      const result = await importSecretariat()
      if (result.success) {
        setMessage('Import complete. Created: ' + (result.data.created.join(', ') || 'none') + '. Already present: ' + (result.data.skipped.join(', ') || 'none') + '.')
        const refreshed = await previewSecretariat()
        if (refreshed.success) setHorses(refreshed.data)
      } else setMessage(result.error)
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
      </div>

      <section className="mb-8 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-700">General discovery</p>
          <h2 className="mt-2 text-xl font-semibold text-zinc-950">Find any horse and expand its family</h2>
          <p className="mt-2 text-sm leading-6 text-zinc-600">Search Wikidata, then discover ancestors or documented offspring. Review the results before importing selected records.</p>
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
                <select value={direction} onChange={(event) => { setDirection(event.target.value as PedigreeDirection); setDiscovery(null) }} className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2">
                  <option value="ancestors">Ancestors</option>
                  <option value="offspring">Offspring</option>
                  <option value="siblings">Brothers &amp; sisters (shared sire or dam)</option>
                </select>
              </label>
              <label className="text-sm">Generations
                <select value={generations} onChange={(event) => { setGenerations(Number(event.target.value)); setDiscovery(null) }} className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2">
                  {[1,2,3,4,5,6].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label className="text-sm">Maximum horses
                <select value={maxHorses} onChange={(event) => { setMaxHorses(Number(event.target.value)); setDiscovery(null) }} className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2">
                  {[10,20,30,40,50,75,100,150,200].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
            </div>
            <button type="button" onClick={handleFamilyPreview} disabled={isPending} className="mt-4 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{isPending ? 'Discovering…' : 'Discover family'}</button>
          </div>
        )}
        {discoveryMessage && <p role="status" className="mt-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{discoveryMessage}</p>}
        {discovery && (
          <div className="mt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-zinc-900">{discovery.length} horses discovered</h3>
              <button type="button" onClick={() => setSelectedIds(discovery.map((item) => item.horse.wikidataId))} className="text-sm text-amber-800 underline">Select all</button>
            </div>
            <p className="text-xs leading-5 text-zinc-500">Check the records you want to import. Existing CMS records will be reused and their populated fields and relationships will not be overwritten.</p>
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
                  <span className="mt-1 block text-xs text-zinc-500">Generation {item.generation} · {item.horse.foaled ?? 'Unknown foaling year'}{item.horse.died ? '–' + item.horse.died : ''} · {item.horse.color ?? 'Color unknown'} · {item.horse.wikidataId}</span>
                  <span className="mt-1 block text-xs text-zinc-500">Sire: {item.sireWikidataId ?? 'Unknown'} · Dam: {item.damWikidataId ?? 'Unknown'}</span>
                  {item.horse.portraitSourceUrl && <a href={item.horse.portraitSourceUrl} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className="mt-1 inline-block text-xs text-amber-800 underline">Review image source and license</a>}
                </span>
              </label>
            ))}
            <div className="rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-950">Images remain preview-only. Import creates horse records and known parent relationships, but does not download images or create Media records. Offspring discovery is limited to horse-class items with documented Wikidata father/mother relationships, so incomplete or missing parentage may not appear.</div>
            <button type="button" onClick={handleFamilyImport} disabled={isPending || selectedIds.length === 0} className="w-full rounded-lg bg-amber-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{isPending ? 'Importing…' : 'Import selected horses into CMS (' + selectedIds.length + ')'}</button>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">Secretariat family</h2>
            <p className="mt-1 text-sm text-zinc-500">Secretariat · Bold Ruler · Somethingroyal</p>
          </div>
          <button type="button" onClick={handlePreview} disabled={isPending} className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50">
            {isPending && !horses ? 'Searching…' : 'Preview horse data'}
          </button>
        </div>
        {message && <p role="status" className="mt-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}
        {horses && (
          <div className="mt-6 space-y-4">
            {horses.map((horse) => (
              <article key={horse.wikidataId} className="rounded-xl border border-zinc-200 p-4">
                <div className="flex flex-col gap-4 sm:flex-row">
                  {horse.portraitUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={horse.portraitUrl} alt={horse.name + ' portrait candidate'} className="h-28 w-24 rounded-lg object-cover" />
                  ) : <div className="flex h-28 w-24 items-center justify-center rounded-lg bg-zinc-100 text-xs text-zinc-400">No Commons image</div>}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-zinc-900">{horse.name}</h3>
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">{horse.role === 'main' ? 'Main horse' : horse.role === 'sire' ? 'Sire record' : 'Dam record'}</span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-500">{horse.wikidataId}{horse.wikipediaTitle ? ' · Wikipedia: ' + horse.wikipediaTitle : ''}</p>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                      <div><dt className="text-xs text-zinc-500">Foaled</dt><dd>{horse.foaled ?? '—'}</dd></div>
                      <div><dt className="text-xs text-zinc-500">Died</dt><dd>{horse.died ?? '—'}</dd></div>
                      <div><dt className="text-xs text-zinc-500">Sex</dt><dd>{horse.sex ?? 'Not specified'}</dd></div>
                      <div><dt className="text-xs text-zinc-500">Color</dt><dd>{horse.color ?? 'Not found in structured data or Wikipedia infobox'}</dd></div>
                      <div><dt className="text-xs text-zinc-500">Country</dt><dd>{horse.country ?? '—'}</dd></div>
                    </dl>
                  </div>
                </div>
                {horse.portraitFileName && (
                  <div className="mt-4 rounded-lg bg-stone-50 p-3 text-sm leading-6">
                    <p className="font-semibold text-zinc-800">Portrait source and license</p>
                    <dl className="mt-1 grid gap-1 sm:grid-cols-2">
                      <div><dt className="inline text-zinc-500">File: </dt><dd className="inline">{horse.portraitFileName}</dd></div>
                      <div><dt className="inline text-zinc-500">Creator: </dt><dd className="inline">{horse.portraitCreator ?? 'Not supplied'}</dd></div>
                      <div><dt className="inline text-zinc-500">License: </dt><dd className="inline">{horse.portraitLicense ?? 'Not supplied'}</dd></div>
                      <div><dt className="inline text-zinc-500">Credit: </dt><dd className="inline">{horse.portraitCredit ?? 'Not supplied'}</dd></div>
                    </dl>
                    {horse.portraitLicenseUrl && <p><a href={horse.portraitLicenseUrl} target="_blank" rel="noreferrer" className="text-amber-800 underline">View license terms</a></p>}
                    {horse.portraitSourceUrl && <p><a href={horse.portraitSourceUrl} target="_blank" rel="noreferrer" className="text-amber-800 underline">View original file page on Wikimedia Commons</a></p>}
                    {horse.portraitAttributionRequired === true && <p className="mt-1 font-medium text-amber-900">Attribution is required by the source metadata.</p>}
                    {horse.portraitAttributionRequired === null && <p className="mt-1 text-amber-900">Attribution requirement was not provided; review the Commons file page before reuse.</p>}
                  </div>
                )}
                {horse.honor && <p className="mt-3 text-sm"><strong>Honors:</strong> {horse.honor}</p>}
                {horse.biography && <p className="mt-3 text-sm leading-6 text-zinc-600">{horse.biography}</p>}
                {horse.wikipediaUrl && <a href={horse.wikipediaUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-amber-800 underline underline-offset-2">Open Wikipedia article</a>}
              </article>
            ))}
            <div className="rounded-lg bg-blue-50 p-4 text-sm leading-6 text-blue-950">
              <strong>Image safety:</strong> Portrait candidates come from the horse's Wikidata Commons image claim. Creator and license details are shown when supplied by Commons. Images are not uploaded to Media or attached to horse records yet; review each file's license and attribution before reuse.
            </div>
            <button type="button" onClick={handleEnrich} disabled={isPending} className="w-full rounded-lg border border-amber-700 px-4 py-3 text-sm font-semibold text-amber-900 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">
              {isPending ? 'Updating…' : 'Fill missing fields on existing records'}
            </button>
            <button type="button" onClick={handleImport} disabled={isPending} className="w-full rounded-lg bg-amber-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50">
              {isPending ? 'Importing…' : 'Import Secretariat and both parents'}
            </button>
          </div>
        )}
      </section>
      <p className="mt-6 text-xs leading-5 text-zinc-500">
        Enrichment only fills blank text/date/sex fields; it never overwrites populated values. Import creates missing horse records only. Portrait images remain preview-only until their licenses and attribution are reviewed.
      </p>
    </main>
  )
}

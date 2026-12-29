'use client'

import { useState, useTransition } from 'react'
import { enrichExistingSecretariat, importSecretariat, previewSecretariat } from './actions'
import type { HorseImportPreview } from '@/lib/racehorse-importer'

export default function HorseImporterClient() {
  const [horses, setHorses] = useState<HorseImportPreview[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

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

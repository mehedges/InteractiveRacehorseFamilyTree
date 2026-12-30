'use client'

import Image from 'next/image'
import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react'

export type HorseCard = {
  id: string; name: string; slug: string; foaled?: number | null; died?: number | null
  sex?: string | null; color?: string | null; country?: string | null; honor?: string | null
  racingCountries?: string[]
  biography?: string | null; source?: string | null; sire?: string; dam?: string
  photo?: string | null; alt?: string | null
}

const icons = {
  search: 'M21 21l-4.5-4.5M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  tree: 'M12 7v5m-7 5v-5h14v5M9 3h6v4H9zM2 17h6v4H2zM16 17h6v4h-6z',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', x: 'm6 6 12 12M18 6 6 18',
  arrow: 'M5 12h14m-6-6 6 6-6 6', external: 'M13 5h6v6m0-6-9 9m8-1v6H5V6h6',
  fit: 'M9 3H3v6m12-6h6v6m0 6v6h-6M3 15v6h6',
  chevron: 'm6 9 6 6 6-6', book: 'M3 4h6a3 3 0 0 1 3 3v14a3 3 0 0 0-3-3H3zM21 4h-6a3 3 0 0 0-3 3v14a3 3 0 0 1 3-3h6z',
  hand: 'M7 12V7a1.5 1.5 0 0 1 3 0v4-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6c0 4-2 6-6 6h-1c-3 0-4-1-6-4l-3-4a1.5 1.5 0 0 1 2-2l2 2',
  feather: 'M20 4c-4-1-8 1-10 5l-4 9 9-4c4-2 6-6 5-10ZM3 21l10-10',
  shuffle: 'M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c5 0 7-12 12-12h3m-4-4 4 4-4 4',
} as const

function Icon({ name, size = 18 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>
}

function Crest({ className = '' }: { className?: string }) {
  return <svg aria-hidden="true" className={className} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.45">
    <path d="M32 3 55 9v22c0 15-9 23-23 30C18 54 9 46 9 31V9Z"/><path opacity=".55" d="m32 7 19 5v19c0 12-7 20-19 26-12-6-19-14-19-26V12Z"/>
    <path strokeLinecap="round" strokeLinejoin="round" d="M21 46c6-2 9-7 10-12l-7 3-5-3 7-10 4-3 1-8 5 7 5-2-1 6c7 5 8 14 3 22H21Zm14-19h.1M38 33c1 4 0 9-3 13M17 43l-3-2m34 2 3-2"/>
  </svg>
}

function dates(h: HorseCard) {
  if (h.foaled && h.died) return `${h.foaled}–${h.died}`
  return h.foaled ? `Foaled ${h.foaled}` : h.died ? `Died ${h.died}` : 'Dates unrecorded'
}

function Portrait({ horse, large = false }: { horse: HorseCard; large?: boolean }) {
  const [broken, setBroken] = useState(false)
  return <div className={`relative isolate grid shrink-0 place-items-center overflow-hidden bg-[#344235] text-[#dac99a] ${large ? 'h-[228px] w-full' : 'h-full w-[47px]'}`}>
    <Crest className={large ? 'w-24 opacity-65' : 'w-8 opacity-70'} />
    {horse.photo && !broken && <Image src={horse.photo} alt={large ? horse.alt || `Portrait of ${horse.name}` : ''} fill sizes={large ? '(max-width: 1023px) 100vw, 336px' : '47px'} className={`object-cover ${large ? 'object-[center_38%]' : ''}`} onError={() => setBroken(true)} />}
    {large && <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#151c13]/85 via-transparent to-transparent" />}
  </div>
}

type Node = { key: string; horse: HorseCard; x: number; y: number }
type Edge = { from: Node; to: Node; maternal: boolean }
const worldWidth = 900
const nodeWidth = 174
const column = (i: number) => 94 + i * 233
const baseHeight = 624
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function indexFoals(horses: HorseCard[]) {
  const foals = new Map<string, HorseCard[]>()
  for (const horse of horses) {
    for (const id of new Set([horse.sire, horse.dam])) {
      if (!id || id === horse.id) continue
      const family = foals.get(id)
      if (family) family.push(horse)
      else foals.set(id, [horse])
    }
  }
  return foals
}

function buildTree(root: HorseCard, horses: Map<string, HorseCard>, foals: Map<string, HorseCard[]>, generations: number, descendants: boolean) {
  const levels = [[root]]
  const depths = new Map([[root.id, 0]])
  const relationships: { from: string; to: string; maternal: boolean }[] = []
  for (let depth = 0; depth < generations && levels[depth]?.length; depth++) {
    const next: HorseCard[] = []
    for (const horse of levels[depth]) {
      const links = descendants
        ? (foals.get(horse.id) ?? []).map((foal) => ({ relative: foal, maternal: foal.dam === horse.id }))
        : [{ relative: horses.get(horse.sire ?? ''), maternal: false }, { relative: horses.get(horse.dam ?? ''), maternal: true }]
      for (const { relative, maternal } of links) {
        if (!relative || relative.id === root.id) continue
        if (!depths.has(relative.id)) {
          depths.set(relative.id, depth + 1)
          next.push(relative)
        }
        relationships.push({ from: horse.id, to: relative.id, maternal })
      }
    }
    if (next.length) levels.push(next)
  }
  const height = Math.max(baseHeight, 84 + 70 * Math.max(...levels.map((level) => level.length)))
  const nodes: Node[] = []
  levels.forEach((level, i) => level.forEach((item, index) => {
    nodes.push({ key: item.id, horse: item, x: column(i), y: 48 + (height - 64) * (index + .5) / level.length })
  }))
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  const edges: Edge[] = relationships.flatMap(({ from, to, maternal }) => {
    const start = byKey.get(from), end = byKey.get(to)
    return start && end && start !== end ? [{ from: start, to: end, maternal }] : []
  })
  return { nodes, edges, height, columns: levels.length }
}

const field = 'min-h-11 w-full rounded-md border border-rule bg-[#fffcf5] px-3 py-2 text-ink'
const quietButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 font-semibold hover:bg-[#eee6d6]'
const greenButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-stud px-4 font-semibold text-[#fff8e9] hover:bg-[#2c4738]'

function Contribution({ dialog, horse }: { dialog: React.RefObject<HTMLDialogElement | null>; horse?: HorseCard }) {
  const [result, setResult] = useState('')
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setPending(true); setResult('')
    try {
      const response = await fetch('/contributions', { method: 'POST', body: data })
      const answer = await response.json()
      if (!response.ok || !answer.ok) setResult(answer.message || 'The contribution could not be saved.')
      else setSent(true)
    } catch { setResult('The contribution could not be saved. Please try again.') }
    finally { setPending(false) }
  }
  return <dialog ref={dialog} aria-labelledby="contribution-title" onClose={() => { setSent(false); setResult('') }} className="m-auto max-h-[calc(100dvh-2rem)] w-[min(94vw,540px)] overflow-y-auto rounded-xl border border-rule bg-paper p-6 text-ink shadow-2xl backdrop:bg-stud/70 sm:p-8">
    <div className="flex items-start justify-between gap-4">
      <div><p className="text-xs font-bold tracking-[.2em] text-brass uppercase">From the community</p><h2 id="contribution-title" className="mt-1 font-display text-3xl">Contribute to the archive</h2></div>
      <button type="button" className={quietButton} aria-label="Close contribution form" onClick={() => dialog.current?.close()}><Icon name="x" /></button>
    </div>
    {sent ? <div className="mt-5 space-y-4" role="status"><p>Your contribution has been received and is pending review. It won’t appear in the public tree until an editor verifies it and adds it to the register.</p><button className={greenButton} onClick={() => dialog.current?.close()}>Done</button></div>
      : <form onSubmit={submit} className="mt-4 grid gap-4 text-sm">
        <p className="text-muted">Share a photograph, source document, or correction. Submissions are private until reviewed.</p>
        <label className="grid gap-1 font-semibold">Horse name<input required name="horseName" key={horse?.id} defaultValue={horse?.name} maxLength={120} className={field} /></label>
        <label className="grid gap-1 font-semibold">Contribution type<select name="kind" className={field}>{['Photograph', 'Document', 'Pedigree correction', 'Other'].map((kind) => <option key={kind}>{kind}</option>)}</select></label>
        <label className="grid gap-1 font-semibold">Notes or source<textarea required name="notes" className={field} rows={3} maxLength={4000} placeholder="What should the archive know about this material?" /></label>
        <label className="grid gap-1 font-semibold">Attachment (optional)<input name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className={field} /><span className="font-normal text-muted">JPG, PNG, WebP or PDF · up to 5 MB. Only share files you have permission to submit.</span></label>
        <label className="grid gap-1 font-semibold">Email (optional)<input name="email" type="email" maxLength={254} className={field} autoComplete="email" /></label>
        {result && <p role="alert" className="text-[#8a392c]">{result}</p>}
        <button disabled={pending} className={`${greenButton} justify-self-start disabled:opacity-70`}>{pending ? 'Sending…' : 'Submit for review'}<Icon name="arrow" /></button>
      </form>}
  </dialog>
}

function RelativeList({ label, horses, empty, onSelect }: { label: string; horses: HorseCard[]; empty: string; onSelect: (horse: HorseCard) => void }) {
  return <section className="border-b border-rule py-3">
    <h3 className="text-sm font-semibold">{label}</h3>
    {horses.length ? <ul className="mt-1 flex flex-wrap gap-1.5">{horses.map((horse) => <li key={horse.id}>
      <button type="button" aria-label={`Center tree on ${horse.name}`} onClick={() => onSelect(horse)} className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-rule px-2.5 text-left text-sm font-semibold text-brass hover:bg-[#eee6d6]">{horse.name}<Icon name="arrow" size={14} /></button>
    </li>)}</ul> : <p className="mt-1 text-sm text-muted">{empty}</p>}
  </section>
}

function Profile({ horse, parents, foals, partners, onClose, onSelect }: { horse: HorseCard; parents: [HorseCard | undefined, HorseCard | undefined]; foals: HorseCard[]; partners: HorseCard[]; onClose: () => void; onSelect: (horse: HorseCard) => void }) {
  const facts = [['Foaled', horse.foaled], ['Died', horse.died], ['Country of origin', horse.country], ['Countries raced in', [...new Set(horse.racingCountries)].join(', ')]]
  return <aside aria-label="Horse profile" className="min-w-0 overflow-hidden rounded-xl border border-rule bg-[#fdf9ef] text-ink shadow-[0_3px_14px_#3f2e1210]">
    <div className="relative">
      <Portrait horse={horse} key={horse.id} large />
      <span className="absolute top-4 left-4 rounded-sm border border-[#e6cf9b]/40 bg-[#1c2e24] px-2.5 py-1.5 text-xs font-bold tracking-[.15em] text-[#fff2d7] uppercase">Horse profile</span>
      <button aria-label="Close horse profile" onClick={onClose} className="absolute top-2.5 right-2.5 grid size-11 place-items-center rounded-full bg-[#203025] text-[#fff3da] hover:bg-[#405342]"><Icon name="x" /></button>
      <div className="absolute right-5 bottom-4 left-5 text-[#fff8e9]">
        <h2 className="font-display text-[34px] leading-[1.12]">{horse.name}</h2>
        <p className="mt-1.5 text-sm font-medium text-[#f6e7cd]">{[dates(horse), [horse.color, horse.sex?.toLowerCase()].filter(Boolean).join(' ')].filter(Boolean).join('  ·  ')}</p>
      </div>
    </div>
    <div className="p-5">
      {horse.alt?.includes('AI-generated') && <p className="mb-3 text-sm text-muted">Illustrative portrait · AI-generated</p>}
      {horse.honor && <div className="mb-3 inline-flex items-center gap-2 rounded-sm border border-[#e6d6ae] bg-[#f5eacf] px-2.5 py-1.5 text-xs font-bold tracking-[.1em] text-[#644b24] uppercase"><span aria-hidden="true">✦</span>{horse.honor}</div>}
      {horse.biography && <p className="text-sm leading-relaxed text-muted">{horse.biography}</p>}
      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 border-y border-rule py-4">
        {facts.map(([label, value]) => <div key={label}><dt className="text-xs font-bold tracking-[.11em] text-brass uppercase">{label}</dt><dd className="mt-1 font-display text-[17px] leading-tight">{value || 'Not recorded'}</dd></div>)}
        {parents.map((parent, index) => <div key={index}><dt className="text-xs font-bold tracking-[.11em] text-brass uppercase">{index === 0 ? 'Sire' : 'Dam'}</dt><dd>
          {parent ? <button type="button" aria-label={`Center tree on ${parent.name}`} onClick={() => onSelect(parent)} className="inline-flex min-h-11 items-center gap-1 text-left font-display text-[17px] leading-tight text-brass hover:underline">{parent.name}<Icon name="arrow" size={14} /></button> : <span className="mt-1 block font-display text-[17px] leading-tight">Not recorded</span>}
        </dd></div>)}
      </dl>
      <RelativeList label="Foals" horses={foals} empty="No foals recorded." onSelect={onSelect} />
      <RelativeList label="Breeding partners" horses={partners} empty="No breeding partners are documented in the foal records." onSelect={onSelect} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2">
        <button onClick={() => onSelect(horse)} className={`${quietButton} -ml-2 text-sm`}><Icon name="tree" size={16} /> Center tree</button>
        {horse.source && <a className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brass hover:underline" href={`https://en.wikipedia.org/wiki/${encodeURIComponent(horse.source.replaceAll(' ', '_'))}`} target="_blank" rel="noreferrer">Wikipedia <Icon name="external" size={15} /></a>}
      </div>
    </div>
  </aside>
}

function Control({ label, icon, children, onClick }: { label: string; icon?: keyof typeof icons; children?: ReactNode; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="grid min-h-11 min-w-11 place-items-center px-2 text-sm font-semibold hover:bg-[#eee6d6]">{icon ? <Icon name={icon} size={17} /> : children}</button>
}

export default function Explorer({ horses }: { horses: HorseCard[] }) {
  const byId = useMemo(() => new Map(horses.map((h) => [h.id, h])), [horses])
  const foalsByParent = useMemo(() => indexFoals(horses), [horses])
  const launchHorses = useMemo(() => {
    const connected = horses.filter((horse) => byId.has(horse.sire ?? '') || byId.has(horse.dam ?? ''))
    const withPortraits = connected.filter((horse) => horse.photo && byId.has(horse.sire ?? '') && byId.has(horse.dam ?? ''))
    return withPortraits.length > 1 ? withPortraits : connected.length > 1 ? connected : horses
  }, [horses, byId])
  const [root, setRoot] = useState<HorseCard>()
  const [selected, setSelected] = useState<HorseCard>()
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [generations, setGenerations] = useState(3)
  const [descendants, setDescendants] = useState(false)
  const [transform, setTransform] = useState({ x: 0, y: 0, zoom: 1 })
  const [size, setSize] = useState({ width: worldWidth, height: baseHeight })
  const [dragging, setDragging] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const about = useRef<HTMLDialogElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; id: number; originX: number; originY: number } | null>(null)
  const graph = useMemo(() => root ? buildTree(root, byId, foalsByParent, generations, descendants) : null, [root, byId, foalsByParent, generations, descendants])
  const foals = selected ? foalsByParent.get(selected.id) ?? [] : []
  const partners = selected ? [...new Set(foals.flatMap((foal) => {
    const other = foal.sire === selected.id ? foal.dam : foal.sire
    return other && other !== selected.id ? [other] : []
  }))].flatMap((id) => {
    const horse = byId.get(id)
    return horse ? [horse] : []
  }).sort((a, b) => a.name.localeCompare(b.name)) : []
  const results = horses.filter((horse) => horse.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8)
  const extent = column((graph?.columns ?? 1) - 1) + 100
  const fitWidth = Math.min(1, size.width / extent)
  const fitHeight = Math.min(1, size.height / (graph?.height ?? baseHeight))
  const base = Math.max(.56, Math.min(fitWidth, fitHeight))
  const scale = base * transform.zoom
  const offsetX = Math.max(0, (size.width - extent * scale) / 2)
  const offsetY = (size.height - (graph?.height ?? baseHeight) * scale) / 2

  useEffect(() => {
    if (!launchHorses.length) return
    const initial = launchHorses[Math.floor(Math.random() * launchHorses.length)]
    setRoot((current) => current ?? initial)
    setSelected((current) => current ?? initial)
  }, [launchHorses])

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setTransform((old) => ({ ...old, zoom: clamp(old.zoom * Math.exp(-event.deltaY / 440), .35, 2.4) }))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => { observer.disconnect(); element.removeEventListener('wheel', wheel) }
  }, [])

  const reset = () => setTransform({ x: 0, y: 0, zoom: 1 })
  const fit = () => setTransform({ x: 0, y: 0, zoom: Math.min(1, fitWidth / base, fitHeight / base) })
  const zoom = (factor: number) => setTransform((old) => ({ ...old, zoom: clamp(old.zoom * factor, .35, 2.4) }))
  function focusHorse(horse: HorseCard) {
    setRoot(horse); setSelected(horse); setQuery(''); setSearchOpen(false); reset()
    viewport.current?.focus({ preventScroll: true })
  }
  function surpriseHorse() {
    const choices = launchHorses.filter((horse) => horse.id !== root?.id)
    const next = choices[Math.floor(Math.random() * choices.length)] ?? horses.find((horse) => horse.id !== root?.id)
    if (next) {
      setDescendants(false)
      focusHorse(next)
    }
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as Element).closest('button')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, id: event.pointerId, originX: transform.x, originY: transform.y }
    setDragging(true)
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current
    if (!from || from.id !== event.pointerId) return
    setTransform((old) => ({ ...old, x: from.originX + event.clientX - from.x, y: from.originY + event.clientY - from.y }))
  }

  return <main className="min-h-screen bg-[#f3eddf] text-ink">
    <header className="border-b border-[#4a5037] bg-stud text-[#fff6e2]">
      <div className="mx-auto flex min-h-[74px] max-w-[1600px] flex-wrap items-center justify-between gap-x-4 px-5 sm:px-9 xl:px-12">
        <a href="/" className="flex min-h-11 items-center gap-3 py-2">
          <Crest className="h-11 w-11 text-[#d6b77b]" />
          <div><div className="font-display text-xl leading-tight sm:text-[23px]">The Thoroughbred Register</div><div className="mt-1 text-xs font-bold tracking-[.19em] text-[#dfc38e] uppercase">An equestrian archive</div></div>
        </a>
        <nav aria-label="Main menu" className="flex flex-wrap items-center gap-1 text-sm sm:gap-5">
          <a href="#pedigree" className="flex min-h-11 items-center gap-2 px-2 text-[#efd6a3]"><Icon name="tree" size={17} /> Explore</a>
          <button onClick={() => about.current?.showModal()} className="min-h-11 px-2 hover:text-[#efd6a3]">About</button>
          <button onClick={() => dialog.current?.showModal()} className="my-2 inline-flex min-h-11 items-center gap-2 rounded-md border border-[#cfaf70] bg-[#e2c68e] px-3 font-bold text-[#273126] hover:bg-[#f5dfb2]"><Icon name="plus" size={17} /> Contribute</button>
        </nav>
      </div>
    </header>

    <section className="relative isolate overflow-hidden border-b border-rule bg-[#f1e8d5]">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_18%_30%,#faf5e9_0%,transparent_65%)]" />
      <svg aria-hidden="true" className="pointer-events-none absolute -top-19 right-[9%] -z-10 hidden h-[365px] w-[365px] rotate-[-19deg] text-[#8c7040]/18 sm:block" viewBox="0 0 200 200" fill="none" stroke="currentColor">
        <circle cx="100" cy="100" r="91"/><circle cx="100" cy="100" r="84" strokeDasharray="1 4"/><circle cx="100" cy="100" r="72"/><path d="M59 52c-45 96 43 144 84 81 11-17 10-50-2-81l-19 8c24 58-8 78-22 77S55 119 78 60l-19-8Z" strokeWidth="2"/><path d="M63 62C28 142 106 183 138 126c7-13 7-38-1-64" strokeDasharray="4 7" strokeWidth="3"/><path d="M100 57v29m-14-14h28M28 100h17m110 0h17M100 19v16m0 130v16"/>
      </svg>
      <div className="mx-auto max-w-[1600px] px-5 pt-7 pb-8 sm:px-9 xl:px-12">
        <p className="flex items-center gap-2.5 text-xs font-bold tracking-[.24em] text-brass uppercase"><span className="h-px w-7 bg-[#a18047]" /><span aria-hidden="true">✦</span> The Bloodline Collection</p>
        <h1 className="mt-2 font-display text-[clamp(2.7rem,5vw,4.15rem)] leading-[1.08] tracking-[-.035em] text-stud">Pedigree <em className="font-normal text-[#795a2e]">Explorer</em></h1>
        <p className="mt-3 text-[15px] text-muted">Trace the bloodlines behind racing’s greatest thoroughbreds.</p>
      </div>
    </section>

    <section id="pedigree" className="mx-auto max-w-[1600px] px-5 py-5 sm:px-9 xl:px-12">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-[320px]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setSearchOpen(false) }}>
          <form role="search" onSubmit={(event) => { event.preventDefault(); if (results[0]) focusHorse(results[0]) }} className="flex min-h-11 items-center gap-2 rounded-md border border-rule bg-[#fcf8ee] px-3 text-muted focus-within:border-brass">
            <Icon name="search" size={17} /><input aria-label="Search horses" aria-controls={searchOpen ? 'horse-results' : undefined} placeholder="Search for a horse…" value={query} onChange={(e) => { setQuery(e.target.value); setSearchOpen(true) }} onFocus={() => setSearchOpen(true)} onKeyDown={(e) => { if (e.key === 'Escape') setSearchOpen(false) }} className="min-h-11 min-w-0 grow text-sm outline-none placeholder:text-muted focus-visible:outline-none" />
          </form>
          {searchOpen && <ul id="horse-results" className="absolute inset-x-0 top-[calc(100%+5px)] z-30 max-h-80 overflow-auto rounded-md border border-rule bg-[#fffbf2] p-1 shadow-xl">
            {results.length ? results.map((horse) => <li key={horse.id}><button onClick={() => focusHorse(horse)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded px-3 text-left text-sm hover:bg-[#f2ebdb]"><span className="font-semibold">{horse.name}</span><span className="text-muted">{dates(horse)}</span></button></li>) : <li className="p-3 text-sm text-muted">No horses found.</li>}
          </ul>}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" disabled={horses.length < 2} onClick={surpriseHorse} className={`${quietButton} border border-rule bg-[#fcf8ee] disabled:opacity-60`}><Icon name="shuffle" size={16} /> Surprise me</button>
          <div aria-label="Pedigree direction" className="flex rounded-md border border-rule bg-[#faf5e9] p-0.5">
            {[['Ancestors', false], ['Offspring', true]].map(([label, value]) => <button key={String(label)} aria-pressed={descendants === value} onClick={() => { setDescendants(Boolean(value)); reset() }} className={`min-h-11 rounded px-3 font-semibold ${descendants === value ? 'bg-stud text-[#fff7e7]' : 'hover:bg-[#eee6d6]'}`}>{label}</button>)}
          </div>
          <label className="flex min-h-11 items-center gap-2 rounded-md border border-rule bg-[#fcf8ee] px-3">
            <span className="sr-only">Generation depth</span><Icon name="tree" size={16} /><select className="min-h-11 bg-transparent font-semibold" value={generations} onChange={(e) => { setGenerations(Number(e.target.value)); reset() }}>
              {[1, 2, 3, 4, 5, 6].map((n) => <option value={n} key={n}>{n} {n === 1 ? 'generation' : 'generations'}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className={`grid items-start gap-4 ${selected ? 'lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_335px]' : ''}`}>
        <div className="overflow-hidden rounded-xl border border-rule bg-[#faf6eb] shadow-[0_3px_14px_#3f2e1210]">
          <div className="flex min-h-[55px] flex-wrap items-center justify-between gap-2 border-b border-rule bg-[#fcf8ee] px-4 py-2">
            <div className="flex items-center gap-2.5"><span className="grid size-8 place-items-center rounded-md bg-[#eae2ce] text-[#6d542e]"><Icon name="tree" size={17} /></span><h2 className="font-display text-lg font-semibold">{root ? `${root.name}’s pedigree` : 'Pedigree chart'}</h2></div>
            {graph && <span className="rounded-full border border-rule bg-[#f5eedf] px-2.5 py-1 text-xs font-semibold text-muted">{new Set(graph.nodes.map((node) => node.horse.id)).size} horses shown</span>}
          </div>
          <div ref={viewport} tabIndex={0} aria-label="Interactive family tree. Arrow keys pan; plus and minus zoom." onPointerDown={pointerDown} onPointerMove={pointerMove} onLostPointerCapture={() => { drag.current = null; setDragging(false) }} onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(1.2) }
            if (event.key === '-') { event.preventDefault(); zoom(1 / 1.2) }
            const delta: Record<string, [number, number]> = { ArrowUp: [0, 55], ArrowDown: [0, -55], ArrowLeft: [55, 0], ArrowRight: [-55, 0] }
            if (delta[event.key]) { event.preventDefault(); const [x, y] = delta[event.key]; setTransform((old) => ({ ...old, x: old.x + x, y: old.y + y })) }
          }} className={`relative h-[530px] touch-none overflow-hidden bg-[#f9f5e9] bg-[radial-gradient(#aa957659_0.8px,transparent_0.8px)] bg-[size:15px_15px] sm:h-[594px] ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}>
            {graph && <div className="pointer-events-none absolute top-0 left-0 origin-top-left select-none" style={{ width: extent, height: graph.height, transform: `translate(${offsetX + transform.x}px,${offsetY + transform.y}px) scale(${scale})` }}>
              {Array.from({ length: graph.columns }, (_, i) => <div key={i} className="absolute top-3 -translate-x-1/2 whitespace-nowrap rounded-sm border border-[#e1d5bc] bg-[#f3ead7] px-2.5 py-1.5 text-xs font-bold tracking-[.14em] text-[#6d542e] uppercase" style={{ left: column(i) }}>
                {(descendants ? ['Subject', 'Offspring', 'Grand-offspring'] : ['Subject', 'Parents', 'Grandparents', 'Great-grandparents'])[i] ?? `Generation ${i}`}
              </div>)}
              <svg aria-hidden="true" className="absolute inset-0 overflow-visible" width={extent} height={graph.height}>
                {graph.edges.map(({ from, to, maternal }) => {
                  const side = to.x < from.x ? -1 : 1
                  const a = from.x + side * nodeWidth / 2
                  const b = from.x === to.x ? a : to.x - side * nodeWidth / 2
                  const m = from.x === to.x ? a + 16 : a + side * 28
                  return <path key={`${from.key}-${to.key}-${maternal}`} d={`M${a} ${from.y} H${m} V${to.y} H${b}`} fill="none" stroke={maternal ? '#aa783f' : '#687e67'} strokeWidth="1.55" strokeDasharray={maternal ? '5 4' : undefined} />
                })}
              </svg>
              {graph.nodes.map(({ key, horse, x, y }) => <button key={key} title={[horse.name, dates(horse), horse.honor || horse.biography].filter(Boolean).join(' · ')} aria-pressed={selected?.id === horse.id} onFocus={(event) => {
                const bounds = event.currentTarget.getBoundingClientRect(), frame = viewport.current?.getBoundingClientRect()
                if (!frame) return
                const dx = bounds.left < frame.left ? frame.left - bounds.left + 12 : bounds.right > frame.right ? frame.right - bounds.right - 12 : 0
                const dy = bounds.top < frame.top ? frame.top - bounds.top + 12 : bounds.bottom > frame.bottom - 49 ? frame.bottom - bounds.bottom - 61 : 0
                if ((dx || dy) && event.currentTarget.matches(':focus-visible')) setTransform((old) => ({ ...old, x: old.x + dx, y: old.y + dy }))
              }} onClick={() => setSelected(horse)} className={`group pointer-events-auto absolute flex h-[59px] w-[174px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center overflow-hidden rounded-md border text-left shadow-[0_2px_6px_#5d492527] hover:z-10 hover:ring-2 hover:ring-[#ab8650] ${selected?.id === horse.id ? 'border-[#b48f52] bg-stud text-[#fff6e3] ring-1 ring-[#b48f52]' : 'border-[#d8cbb4] bg-[#fffcf3]'}`} style={{ left: x, top: y }}>
                <Portrait horse={horse} />
                <span className="min-w-0 px-2"><span className="block font-display text-[15px] leading-tight font-semibold [overflow-wrap:anywhere]">{horse.name}</span><span className={`mt-1 block text-xs ${selected?.id === horse.id ? 'text-[#ecd5a5]' : 'text-muted'}`}>{dates(horse)}</span></span>
              </button>)}
            </div>}
            {(!graph || graph.nodes.length === 1) && <div className="pointer-events-none absolute inset-x-5 top-20 mx-auto max-w-sm rounded-lg border border-rule bg-paper p-5 text-center text-sm text-muted">{graph ? `No ${descendants ? 'offspring' : 'ancestors'} are currently recorded for this horse.` : horses.length ? 'Search the register to explore a pedigree.' : 'No horse records are available yet. You can help build the archive by contributing a source.'}</div>}
            <div className="absolute bottom-3 left-3 flex divide-x divide-rule overflow-hidden rounded-md border border-rule bg-[#fffaf0] shadow-sm">
              <Control label="Zoom out" icon="minus" onClick={() => zoom(1 / 1.2)} /><Control label="Reset zoom" onClick={reset}>{Math.round(transform.zoom * 100)}%</Control><Control label="Zoom in" icon="plus" onClick={() => zoom(1.2)} /><Control label="Fit tree to view" icon="fit" onClick={fit} />
            </div>
            <p className="absolute right-3 bottom-3 hidden min-h-11 items-center gap-2 rounded-md border border-rule bg-[#fffaf0] px-3 text-sm text-muted md:flex"><Icon name="hand" size={16} /> Drag to pan</p>
          </div>
          <div className="flex min-h-[52px] flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule px-4 py-2 text-sm text-muted">
            <span className="flex items-center gap-2"><span className="w-6 border-t-2 border-[#687e67]"/> Sire line</span>
            <span className="flex items-center gap-2"><span className="w-6 border-t-2 border-dashed border-[#aa783f]"/> Dam line</span>
            <span className="flex items-center gap-2"><span className="size-2.5 rounded-[2px] bg-stud ring-1 ring-[#b48f52]"/> Selected horse</span>
          </div>
        </div>
        {selected && <div className="grid gap-4">
          <Profile horse={selected} parents={[byId.get(selected.sire ?? ''), byId.get(selected.dam ?? '')]} foals={foals} partners={partners} onClose={() => { setSelected(undefined); viewport.current?.focus({ preventScroll: true }) }} onSelect={focusHorse} />
          <button onClick={() => dialog.current?.showModal()} className="flex min-h-[82px] items-center justify-between gap-3 rounded-xl border border-rule bg-[#eee5d1] p-4 text-left hover:bg-[#e8dcc2]">
            <span className="grid size-10 shrink-0 place-items-center rounded-full border border-[#cdb98d] text-brass"><Icon name="feather" size={19} /></span>
            <span className="grow"><span className="block font-display text-base font-semibold">Help enrich the archive</span><span className="text-sm text-muted">Share a photo or historical record.</span></span><Icon name="arrow" size={17} />
          </button>
        </div>}
      </div>
      <footer className="mt-5 flex flex-wrap justify-between gap-3 border-t border-rule py-4 text-sm text-muted"><span>The Thoroughbred Register</span><span>Illustrative portraits are not archival photographs.</span></footer>
    </section>
    <Contribution dialog={dialog} horse={selected} />
    <dialog ref={about} aria-labelledby="about-title" className="m-auto w-[min(92vw,500px)] rounded-xl border border-rule bg-paper p-6 text-ink shadow-2xl backdrop:bg-stud/70">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold tracking-[.2em] text-brass uppercase">An equestrian archive</p><h2 id="about-title" className="mt-1 font-display text-3xl">About the register</h2></div><button aria-label="Close about" onClick={() => about.current?.close()} className={quietButton}><Icon name="x" /></button></div>
      <p className="mt-4 leading-relaxed text-muted">The register traces the ancestry and offspring of thoroughbred racehorses. Select a horse to see its profile or make it the subject of the chart. Some horses have illustrative portraits rather than historical photographs.</p>
      <p className="mt-3 leading-relaxed text-muted">You can contribute material for editorial review. Submitting a record never changes the public pedigree directly.</p>
    </dialog>
  </main>
}

import type { Metadata } from 'next'
import { unstable_cache } from 'next/cache'
import { getPayload } from 'payload'
import config from '@payload-config'
import Explorer, { type HorseCard } from './explorer'

export const metadata: Metadata = { title: 'The Thoroughbred Register · Pedigree Explorer', description: 'An interactive archive of thoroughbred racing pedigrees.' }
export const dynamic = 'force-static'

const getHorses = unstable_cache(async (): Promise<HorseCard[]> => {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'horses', depth: 1, pagination: false, sort: 'name', overrideAccess: false,
  })
  return docs.map((horse) => ({
    id: String(horse.id), name: horse.name, slug: horse.slug,
    foaled: horse.foaled, died: horse.died, sex: horse.sex, color: horse.color,
    country: horse.country, honor: horse.honor, biography: horse.biography, source: horse.wikipediaTitle,
    racingCountries: horse.racingCountries?.map(({ country }) => country.trim()).filter(Boolean),
    sire: horse.sire ? String(typeof horse.sire === 'object' ? horse.sire.id : horse.sire) : undefined,
    dam: horse.dam ? String(typeof horse.dam === 'object' ? horse.dam.id : horse.dam) : undefined,
    photo: typeof horse.portrait === 'object' ? horse.portrait?.url : undefined,
    alt: typeof horse.portrait === 'object' ? horse.portrait?.alt : undefined,
  }))
}, ['register-pedigree-v2'], { tags: ['register-pedigree'] })

export default async function HomePage() {
  return <Explorer horses={await getHorses()} />
}

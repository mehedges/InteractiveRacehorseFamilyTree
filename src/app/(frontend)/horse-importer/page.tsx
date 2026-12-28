import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import config from '@payload-config'
import HorseImporterClient from './HorseImporterClient'

export const dynamic = 'force-dynamic'

export default async function HorseImporterPage() {
  const payload = await getPayload({ config: await config })
  const auth = await payload.auth({ headers: await headers() })

  if (!auth.user || auth.user.collection !== 'admins') {
    redirect('/')
  }

  return <HorseImporterClient />
}

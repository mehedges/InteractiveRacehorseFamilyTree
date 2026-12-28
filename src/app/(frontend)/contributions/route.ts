import config from '@payload-config'
import { getPayload } from 'payload'

const kinds = ['Photograph', 'Document', 'Pedigree correction', 'Other'] as const
const maxFile = 5 * 1024 * 1024
const failure = (message: string, status = 400) => Response.json({ ok: false, message }, { status })

export async function POST(request: Request) {
  const size = Number(request.headers.get('content-length'))
  if (!size || size > maxFile + 32768) return failure('Please keep your attachment under 5 MB.', 413)
  let form: FormData
  try { form = await request.formData() } catch { return failure('The submission could not be read.') }
  const text = (field: string) => {
    const val = form.get(field)
    return typeof val === 'string' ? val.trim() : ''
  }
  const horseName = text('horseName'), notes = text('notes'), email = text('email')
  const kind = kinds.find((value) => value === text('kind'))
  if (!horseName || horseName.length > 120 || !kind || !notes || notes.length > 4000) return failure('Enter a horse name, contribution type and notes.')
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return failure('Please enter a valid email address.')
  const attachment = form.get('file')
  let file: { name: string; mimetype: string; data: Buffer; size: number } | undefined
  if (attachment instanceof File && attachment.size > 0) {
    if (attachment.size > maxFile) return failure('Please keep your attachment under 5 MB.', 413)
    const bytes = Buffer.from(await attachment.arrayBuffer())
    const signature = bytes.subarray(0, 12)
    const format = signature.subarray(0, 3).toString('hex') === 'ffd8ff' ? ['image/jpeg', 'jpg']
      : signature.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? ['image/png', 'png']
      : signature.toString('ascii', 0, 4) === 'RIFF' && signature.toString('ascii', 8, 12) === 'WEBP' ? ['image/webp', 'webp']
      : signature.toString('ascii', 0, 5) === '%PDF-' ? ['application/pdf', 'pdf'] : null
    if (!format) return failure('Attach a JPG, PNG, WebP or PDF file.')
    file = { name: `submission-${crypto.randomUUID()}.${format[1]}`, mimetype: format[0], data: bytes, size: bytes.length }
  }
  try {
    const payload = await getPayload({ config })
    const { user } = await payload.auth({ headers: request.headers })
    await payload.create({ collection: 'contributions', data: { horseName, kind, notes, status: 'pending', ...(email ? { email } : {}) },
      file, user, depth: 0, overrideAccess: false, context: { archiveSubmission: true } })
    return Response.json({ ok: true }, { status: 201 })
  } catch {
    return failure('The archive could not save your contribution. Please try again.', 500)
  }
}

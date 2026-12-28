import { revalidatePath, revalidateTag } from 'next/cache'

export function invalidatePedigree() {
  try {
    revalidateTag('register-pedigree', { expire: 0 })
    revalidatePath('/')
  } catch (error) {
    // Payload CLI writes run outside a Next.js request.
    if (!(error instanceof Error) || !error.message.includes('static generation store')) throw error
  }
}

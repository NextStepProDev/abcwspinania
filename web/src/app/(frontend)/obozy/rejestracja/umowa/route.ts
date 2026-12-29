import { getPayload } from 'payload'
import config from '@payload-config'

import { contractOf, findByToken, openChildren, pdfResponse } from '@/lib/campRegistration'
import { takeToken, type Bucket } from '@/lib/rateLimit'

/**
 * The PDF is several hundred kilobytes read from the database, or — for one
 * sent before 0.14.0 — built anew, fonts and all: the most work one address of
 * the site can cost the server. Five at once, then one a minute,
 * per booking: a parent never notices, a script with one link stops there
 * (audit, 26.12.2026). Only for links that work, so made-up ones cannot fill
 * the memory. A module variable is enough: this route alone uses it.
 */
const DOWNLOADS = { capacity: 5, perMinute: 1 }
const downloads = new Map<string, Bucket>()

/**
 * GET /obozy/rejestracja/umowa?token=… — the parent's contract, from the
 * registration link (the same key as the form) or from "Moje konto". Only
 * once it was sent: before that the price and the day are not settled.
 */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token') ?? ''
  const payload = await getPayload({ config })
  const ctx = await findByToken(payload, token).catch(() => null)
  const sent = ctx ? openChildren(ctx).find((c) => c.booking.contractSentAt)?.booking : null
  if (!sent) return new Response('Umowy jeszcze nie ma albo link nie działa.', { status: 404 })
  if (!takeToken(downloads, String(sent.id), DOWNLOADS, Date.now())) {
    return new Response('Umowa była przed chwilą pobierana kilka razy. Spróbuj za minutę.', {
      status: 429,
    })
  }
  const contract = await contractOf(payload, sent)
  if (!contract) return new Response('Umowy nie udało się utworzyć.', { status: 500 })
  return pdfResponse(contract)
}

import type { Payload } from 'payload'

import { visitorKey } from '@/lib/actionLimit'
import { publicUrl } from '@/lib/email/links'
import { bookingSurgeNotification } from '@/lib/email/templates'
import { DAY_MS, returnTokens, takeToken, type Bucket } from '@/lib/rateLimit'

/**
 * Fake bookings: how many places one visitor may take, and a word to the
 * school when unusually many arrive.
 *
 * Why: a booking needs no account and no confirmed address, so a script could
 * fill every course and camp in an evening — `actionLimit.ts` stops at ten a
 * minute, which is 14 000 a day (audit, 26.12.2026). Decided then: limits and
 * an email, no "are you human" test.
 *
 * Twelve at once, then one every two hours — a bucket, so up to twice that on
 * the first day. Counted in PLACES, not forms: a camp form takes up to six
 * children. Only places really taken count — a double click, a session just
 * closed or an error gives them back. By visitor address, like
 * `actionLimit.ts` (which see for the address and for `globalThis`); a school
 * or an office behind one address has the phone.
 */
export const PLACES_PER_DAY = 12
const PLACES = { capacity: PLACES_PER_DAY, perMinute: PLACES_PER_DAY / 1440 }

/** More places than this from the site in an hour, or in a day: tell the school. */
export const SURGE = { hour: 15, day: 30 }

const store = globalThis as typeof globalThis & {
  __bookedPlaces?: Map<string, Bucket>
  __surgeReportedAt?: number
}

export interface PlacesHold {
  /** False: this visitor has not that many left now — answer with `tooManyPlaces`. */
  ok: boolean
  /** Places that were not booked after all. */
  giveBack: (count: number) => void
}

/** Holds `count` places of the visitor's allowance: all of them or none. */
export async function holdPlaces(count: number): Promise<PlacesHold> {
  return holdPlacesFor(await visitorKey(), count, Date.now())
}

/** `holdPlaces` for a known key — apart, so the tests can name the visitor. */
export function holdPlacesFor(key: string | null, count: number, now: number): PlacesHold {
  if (key === null) return { ok: true, giveBack: () => undefined }
  const buckets = (store.__bookedPlaces ??= new Map())
  if (!takeToken(buckets, key, PLACES, now, count)) return { ok: false, giveBack: () => undefined }
  return { ok: true, giveBack: (n) => n > 0 && returnTokens(buckets, key, PLACES, n) }
}

/** With the school's number: there may be a real group behind one address. */
export function tooManyPlaces(phone: string | null | undefined): string {
  return `Z tego łącza przyszło dziś już dużo zapisów i strona nie przyjmie kolejnych. Zadzwoń do nas${phone ? `: ${phone}` : ''} — zapiszemy Cię przez telefon.`
}

/**
 * After a booking from the site: one email a day to the school when many came
 * at once. It blocks nothing — a new date announced on Facebook looks the
 * same. Only bookings from the site carry a consent date; those typed in the
 * panel do not count. Never throws: the booking is already saved.
 */
export async function reportBookingSurge(payload: Payload): Promise<void> {
  const to = process.env.ADMIN_NOTIFY_EMAIL
  if (!to) return
  const now = Date.now()
  const reported = store.__surgeReportedAt
  if (reported && now - reported < DAY_MS) return
  try {
    const since = async (ms: number) =>
      (
        await payload.count({
          collection: 'bookings',
          where: {
            and: [
              { createdAt: { greater_than: new Date(now - ms).toISOString() } },
              { consentDate: { exists: true } },
            ],
          },
          overrideAccess: true,
        })
      ).totalDocs
    const [lastHour, lastDay] = [await since(DAY_MS / 24), await since(DAY_MS)]
    if (lastHour <= SURGE.hour && lastDay <= SURGE.day) return
    // Another booking may have got here while this one was counting.
    if (store.__surgeReportedAt !== reported) return
    store.__surgeReportedAt = now
    const email = bookingSurgeNotification({
      lastHour,
      lastDay,
      adminUrl: `${publicUrl()}/admin/collections/bookings?sort=-createdAt`,
    })
    await payload
      .sendEmail({ to, subject: email.subject, html: email.html, text: email.text })
      .catch((error: unknown) => {
        store.__surgeReportedAt = reported // the next booking tries again
        throw error
      })
  } catch (error) {
    payload.logger.error({ err: error }, 'Failed to report many bookings at once')
  }
}

/** Tests only: nobody booked anything, nothing was reported. */
export function forgetBookingLimits(): void {
  store.__bookedPlaces = undefined
  store.__surgeReportedAt = undefined
}

import crypto from 'node:crypto'

import type { Payload, PayloadRequest } from 'payload'

import { idOf } from '@/lib/bookingEffects'
import type { Booking } from '@/payload-types'

/**
 * What a changed email address takes with it (audit, 29.12.2026).
 *
 * The registration form opens from a link alone, with a child's health data
 * behind it. The school corrected a mistyped address — and whoever got the
 * first email kept a working link, the contract and, with an account on the
 * old address, the booking in "Moje konto". So a new address on a booking
 * means: a new link for the whole sign-up, the same address on its siblings,
 * and no tie to an account of another address.
 */

/** `req.context` key: old token → its replacement, one per sign-up in this request. */
const REPLACED = 'replacedRegistrationTokens'
/** `req.context` key: the bookings whose parent is owed the new link. */
const OWED = 'registrationLinksOwed'

const spelled = (email: unknown) =>
  typeof email === 'string' ? email.trim().toLowerCase() || null : null

/**
 * For the bookings' `beforeChange`, after the address is normalised. Changes
 * `data` in place; the siblings are written through the database adapter — a
 * save through the collection would run these hooks again from inside one.
 */
export async function followNewAddress(
  data: Partial<Booking>,
  original: Partial<Booking> | undefined,
  req: PayloadRequest,
): Promise<void> {
  if (!original || data.email === undefined) return
  const before = spelled(original.email)
  const after = spelled(data.email)
  if (before === after) return
  const { payload } = req

  // The account of the old address loses the booking, unless the school picked
  // an account in the same save. The new address's own account gets it at its
  // next login (`claimBookings`).
  const customer = idOf(data.customer ?? original.customer)
  let detach = false
  if (customer !== null && customer === idOf(original.customer)) {
    const { docs } = await payload.find({
      collection: 'customers',
      where: { id: { equals: customer } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      req,
    })
    detach = spelled(docs[0]?.email) !== after
    if (detach) data.customer = null
  }

  const old = original.registrationToken
  if (!old) return
  const replaced = (req.context[REPLACED] ??= {}) as Record<string, string>
  const first = replaced[old] === undefined
  const token = (replaced[old] ??= crypto.randomBytes(32).toString('hex'))
  data.registrationToken = token
  if (!first) return

  const { docs: siblings } = await payload.find({
    collection: 'bookings',
    where: {
      and: [
        { registrationToken: { equals: old } },
        { id: { not_equals: original.id } },
        // `original.email` as stored: rows from before the one spelling exist.
        original.email ? { email: { equals: original.email } } : { email: { exists: false } },
      ],
    },
    limit: 50,
    depth: 0,
    overrideAccess: true,
    req,
  })
  for (const sibling of siblings) {
    await payload.db.updateOne({
      collection: 'bookings',
      id: sibling.id,
      data: {
        email: after,
        registrationToken: token,
        ...(detach && idOf(sibling.customer) === customer ? { customer: null } : {}),
      },
      req,
    })
  }
  const owed = (req.context[OWED] ??= []) as unknown[]
  if (after) owed.push(original.id)
}

/** Once per sign-up: is this the booking whose save replaced the link? */
export function takeOwedLink(id: number, req: PayloadRequest): boolean {
  const owed = req.context[OWED] as unknown[] | undefined
  const at = owed?.indexOf(id) ?? -1
  if (at === -1) return false
  owed!.splice(at, 1)
  return true
}

/**
 * For the customers' `afterChange`: the account's upcoming bookings that carried
 * its old address take the new one — through the collection, so each gets
 * `followNewAddress`. Past ones stay the record they were.
 */
export async function moveUpcomingBookings(
  payload: Payload,
  customerId: number,
  from: string,
  to: string,
  req: PayloadRequest,
): Promise<void> {
  const { errors } = await payload.update({
    collection: 'bookings',
    where: {
      and: [
        { customer: { equals: customerId } },
        { email: { equals: from } },
        { sessionStart: { greater_than: new Date().toISOString() } },
      ],
    },
    data: { email: to },
    overrideAccess: true,
    context: { skipRecount: true },
    req,
  })
  if (errors.length) throw new Error(`${errors.length} upcoming booking(s) kept the old address`)
}

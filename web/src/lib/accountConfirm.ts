import type { Payload } from 'payload'

import { VERIFY_LINK_HOURS } from '@/collections/Customers'
import { loginFailure } from '@/lib/authErrors'
import { claimBookings } from '@/lib/bookingEffects'
import { isExpired } from '@/lib/expiry'
import type { Customer } from '@/payload-types'

/**
 * Confirming a participant's address: the link from the email AND the
 * account's password, together.
 *
 * ⚠️ Why the link alone is not enough (audit, 22.12.2026). Anyone can register
 * an account on somebody else's address, with a password of their own. The
 * link then goes to the owner of the address — and until that day opening it
 * confirmed the account, so one click out of habit, or a mail scanner opening
 * links ahead of the person, handed the stranger a working login. Confirming
 * also attaches the bookings made with that address (`claimBookings`), and
 * with them the camp form: the child's PESEL and health. Each half is now
 * useless alone: the owner of the inbox does not know the stranger's
 * password, and the stranger never sees the link. The owner's way in is a new
 * password from "Nie pamiętam hasła" — it replaces the stranger's.
 *
 * Opening the link therefore changes nothing; the page only looks
 * (`confirmationLinkState`).
 */

export type LinkState = 'ready' | 'confirmed' | 'expired' | 'invalid'

async function accountByToken(payload: Payload, token: string): Promise<Customer | null> {
  if (!token) return null
  // ⚠️ `overrideAccess` and `showHiddenFields`: the token is a hidden field
  // and an anonymous visitor reads no accounts. Only the account holding
  // exactly this token is looked at.
  const { docs } = await payload.find({
    collection: 'customers',
    where: { _verificationToken: { equals: token } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    showHiddenFields: true,
  })
  return docs[0] ?? null
}

/**
 * Payload's token never expires, so the age is checked HERE, against
 * `verificationSentAt` (set on every sending, `lib/accountEmails.ts`; an
 * account from before that field falls back to `createdAt`).
 */
function stateOf(account: Customer | null, now: Date): LinkState {
  if (!account) return 'invalid'
  // Checked before the age: a link opened again after 48 h still belongs to
  // a confirmed address, and "expired, send a new one" would be untrue.
  if (account._verified) return 'confirmed'
  const sentAt = account.verificationSentAt ?? account.createdAt
  return isExpired(sentAt, VERIFY_LINK_HOURS, now) ? 'expired' : 'ready'
}

/** What the link is worth right now. Reads only. */
export async function confirmationLinkState(payload: Payload, token: string): Promise<LinkState> {
  return stateOf(await accountByToken(payload, token), new Date())
}

export type ConfirmResult =
  | { kind: 'loggedIn'; token: string; exp?: number }
  | { kind: 'wrongPassword' }
  | { kind: 'expired' | 'invalid' }

/**
 * Confirms the address and logs the person in. The password is checked by
 * Payload's own login, so wrong guesses count towards the same lock.
 *
 * ⚠️ The token is KEPT after confirming, not cleared as Payload's
 * `verifyEmail` does (reported 10.10.2026): a link opened again finds an
 * account already confirmed and says so, instead of "Link nie działa". It
 * costs nothing — on a confirmed account the token opens nothing — and the
 * next link sent replaces it, so only the newest one works.
 */
export async function confirmWithPassword(
  payload: Payload,
  token: string,
  password: string,
): Promise<ConfirmResult> {
  const account = await accountByToken(payload, token)
  const state = stateOf(account, new Date())
  if (!account || state === 'invalid') return { kind: 'invalid' }
  if (state === 'expired') return { kind: 'expired' }

  const logIn = () =>
    payload.login({ collection: 'customers', data: { email: account.email, password } })

  let session: Awaited<ReturnType<typeof logIn>>
  try {
    // Succeeds at once when the address is confirmed already (a double click).
    session = await logIn()
  } catch (error) {
    const failure = loginFailure(error)
    if (failure === 'rejected') return { kind: 'wrongPassword' }
    // "Not confirmed" is said only AFTER the password check
    // (`auth/operations/login.js`), so here the password was right.
    if (failure !== 'unverified') throw error
    // Through the database adapter: `payload.update` runs the `_verified`
    // field's own hook (`auth/baseFields/verification.js`), which clears the
    // token the moment `_verified` turns true — see above.
    await payload.db.updateOne({
      collection: 'customers',
      id: account.id,
      data: { _verified: true },
    })
    session = await logIn()
  }
  if (!session.token) throw new Error('Payload returned no token')
  // The address is proven — bookings made with it join the account.
  await claimBookings(payload, account).catch((e) => console.error('claim failed:', e))
  return { kind: 'loggedIn', token: session.token, exp: session.exp }
}

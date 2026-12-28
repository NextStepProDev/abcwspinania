import type { Payload, PayloadRequest } from 'payload'

import { visitorKey } from '@/lib/actionLimit'
import { countLastDay, DAY_MS } from '@/lib/rateLimit'

/**
 * Who may use how much of Brevo's 300 emails a day (the free plan, one pool
 * for the whole site).
 *
 * Why: anyone can make the site send — a password link, a confirmation, a
 * message to the school — and once the 300 are gone, a parent's booking
 * confirmation and contract do not go out either (audit, 26.12.2026). The
 * limits per visitor (`actionLimit.ts`, nginx) do not help against someone
 * who changes address.
 *
 * So everything a stranger can trigger, plus the broadcasts, shares
 * `SHARED_DAILY`, and the rest — 100 a day — is left for bookings,
 * contracts, reminders and changes of status. Those never ask here. Only the
 * school itself can eat into the 100: a broadcast to people booked on
 * something is counted but never held back (`NEWSLETTER_DAILY`). Inside
 * the shared part each kind has a ceiling of its own, so a flood of one (say
 * the newsletter form) does not close the others — and each visitor has
 * `VISITOR_DAILY` of them all: without it one person, inside the ten attempts
 * a minute, took a whole ceiling, and nobody else got a new password that day
 * (audit, 29.12.2026).
 *
 * Counted in any 24 hours, not by calendar day: when Brevo's day turns does
 * not matter then. In process memory, on `globalThis`, for the reason given in
 * `actionLimit.ts`; a restart forgets it. The broadcasts are counted from the
 * database (`broadcast-deliveries`).
 *
 * ⚠️ On a paid Brevo plan these numbers go up — all of them are here.
 */
export const SHARED_DAILY = 200

export const MAIL_CEILINGS = {
  /** "Set a new password", "you already have an account" — participants. */
  password: 40,
  /** Confirming an address, "set a password" for an account made with a booking. */
  account: 60,
  /** The newsletter's confirmation link. */
  newsletter: 40,
  /** The school's notice about a message from the contact form. */
  contact: 40,
  /** The school's notice about a CORRECTED camp registration form. */
  correction: 30,
  /** "Set a new password" for the panel. */
  panel: 20,
} as const

/**
 * Emails of all these kinds one visitor (one address) may cause in 24 hours.
 * An ordinary one causes two or three: a confirmation, a lost password.
 */
export const VISITOR_DAILY = 10

export type BudgetKind = keyof typeof MAIL_CEILINGS

type Req = Partial<PayloadRequest>

/** Noted on a booking whose new account got no "set a password" email. */
export const ACCOUNT_MAIL_REFUSED =
  'dzienny limit maili o kontach jest wyczerpany; poproś tę osobę, żeby jutro użyła „Nie pamiętam hasła” na stronie logowania'

/**
 * Newsletter emails in any 24 hours. Only the newsletter: a message to the
 * people booked on a course ("jutro spotykamy się gdzie indziej") cannot wait
 * for tomorrow, and those lists are short.
 */
export const NEWSLETTER_DAILY = 150

const store = globalThis as typeof globalThis & {
  __mailsSent?: Partial<Record<BudgetKind, number[]>>
  __mailsByVisitor?: Map<string, number[]>
}

function sentBy(kind: BudgetKind): number[] {
  store.__mailsSent ??= {}
  return (store.__mailsSent[kind] ??= [])
}

/** Above this many visitors, those whose day has passed are dropped. */
const PRUNE_ABOVE = 5000

function sentFor(visitor: string, now: number): number[] {
  const visitors = (store.__mailsByVisitor ??= new Map())
  if (visitors.size > PRUNE_ABOVE)
    for (const [key, times] of visitors) if (!countLastDay(times, now)) visitors.delete(key)
  const times = visitors.get(visitor) ?? []
  visitors.set(visitor, times)
  return times
}

/** Whose allowance an email comes from; null: nobody's — the school in the panel, a test. */
async function payer(req?: Req): Promise<string | null> {
  return req?.user?.collection === 'users' ? null : visitorKey()
}

function sentByVisitors(now: number): number {
  return (Object.keys(MAIL_CEILINGS) as BudgetKind[]).reduce(
    (sum, kind) => sum + countLastDay(sentBy(kind), now),
    0,
  )
}

async function broadcastsSent(payload: Payload, now: number, req?: Req): Promise<number> {
  const { totalDocs } = await payload.count({
    collection: 'broadcast-deliveries',
    where: { sentAt: { greater_than: new Date(now - DAY_MS).toISOString() } },
    req,
    overrideAccess: true,
  })
  return totalDocs
}

function fits(kind: BudgetKind, broadcasts: number, visitor: string | null): boolean {
  const now = Date.now()
  return (
    (visitor === null || countLastDay(sentFor(visitor, now), now) < VISITOR_DAILY) &&
    countLastDay(sentBy(kind), now) < MAIL_CEILINGS[kind] &&
    sentByVisitors(now) + broadcasts < SHARED_DAILY
  )
}

/**
 * Is there an email of this kind left? Spends nothing.
 *
 * ⚠️ `req` here and in `takeMail`: from a hook, always — the save holds a
 * database connection and must not wait for a second one (CLAUDE.md, rule 33).
 */
export async function mailLeft(payload: Payload, kind: BudgetKind, req?: Req): Promise<boolean> {
  const visitor = await payer(req)
  return fits(kind, await broadcastsSent(payload, Date.now(), req), visitor)
}

/** Counts an email about to go out, when `mailLeft` was asked before. `visitor`: `visitorKey()`. */
export function countMail(kind: BudgetKind, visitor: string | null = null): void {
  const now = Date.now()
  sentBy(kind).push(now)
  if (visitor !== null) sentFor(visitor, now).push(now)
}

/**
 * Takes one email of this kind. False = do not send it: the ceiling is
 * reached, or this visitor's own share. The refusal is logged; what the person sees is the caller's
 * matter — never an answer that depends on whose address was typed.
 */
export async function takeMail(payload: Payload, kind: BudgetKind, req?: Req): Promise<boolean> {
  return takeMailFor(await payer(req), payload, kind, req)
}

/** `takeMail` for a known visitor — apart, so the tests can name one. */
export async function takeMailFor(
  visitor: string | null,
  payload: Payload,
  kind: BudgetKind,
  req?: Req,
): Promise<boolean> {
  const broadcasts = await broadcastsSent(payload, Date.now(), req)
  // No `await` between the check and the count: two requests at the same
  // moment must not both take the last one.
  if (fits(kind, broadcasts, visitor)) {
    countMail(kind, visitor)
    return true
  }
  payload.logger.warn(`Email (${kind}) not sent: today's share, or this visitor's, is used up`)
  return false
}

/**
 * How many newsletter emails may go out right now, and when to look again if
 * none: the moment the oldest of the last day's broadcasts turns 24 hours old.
 */
export async function newsletterRoom(
  payload: Payload,
): Promise<{ left: number; nextAt: Date | null }> {
  const now = Date.now()
  const used = await broadcastsSent(payload, now)
  const left = Math.min(NEWSLETTER_DAILY, SHARED_DAILY - sentByVisitors(now)) - used
  if (left > 0) return { left, nextAt: null }
  const { docs } = await payload.find({
    collection: 'broadcast-deliveries',
    where: { sentAt: { greater_than: new Date(now - DAY_MS).toISOString() } },
    sort: 'sentAt',
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const oldest = docs[0]?.sentAt
  // No broadcast in the way: the visitors' emails took it all. Look in an hour.
  const next = oldest ? Date.parse(oldest) + DAY_MS + 1000 : now + DAY_MS / 24
  return { left: 0, nextAt: new Date(next) }
}

/** Tests only: a fresh day. */
export function forgetSentMail(): void {
  store.__mailsSent = {}
  store.__mailsByVisitor = undefined
}

/**
 * A token bucket per key — the arithmetic of `lib/actionLimit.ts`, with no
 * Next or Payload import so `node --test` can run it.
 *
 * Each key starts with `capacity` tokens and gets `perMinute` back every
 * minute, never above `capacity`. A request spends one; with none left it is
 * refused. The same shape as nginx's `limit_req … burst=… nodelay`.
 */

export interface Bucket {
  tokens: number
  /** When `tokens` was last brought up to date, in ms. */
  at: number
}

export interface BucketLimit {
  capacity: number
  perMinute: number
}

/** Above this many keys, buckets that have refilled completely are dropped. */
const PRUNE_ABOVE = 5000

/**
 * Tokens earned since `at`. Never negative: a clock stepped back (NTP) would
 * otherwise read as minus hundreds of tokens and lock an address out for as
 * long as the clock went back.
 */
function refill(limit: BucketLimit, at: number, now: number): number {
  return (Math.max(0, now - at) / 60_000) * limit.perMinute
}

/**
 * Spends `cost` tokens of `key`'s bucket (one by default). False when there
 * are not that many left — then nothing is spent: all or none.
 */
export function takeToken(
  buckets: Map<string, Bucket>,
  key: string,
  limit: BucketLimit,
  now: number,
  cost = 1,
): boolean {
  if (buckets.size > PRUNE_ABOVE) prune(buckets, limit, now)
  const bucket = buckets.get(key)
  const tokens = bucket
    ? Math.min(limit.capacity, bucket.tokens + refill(limit, bucket.at, now))
    : limit.capacity
  if (tokens < cost) {
    buckets.set(key, { tokens, at: now })
    return false
  }
  buckets.set(key, { tokens: tokens - cost, at: now })
  return true
}

/** Gives tokens back — what they were taken for did not happen. */
export function returnTokens(
  buckets: Map<string, Bucket>,
  key: string,
  limit: BucketLimit,
  count: number,
): void {
  const bucket = buckets.get(key)
  if (bucket) bucket.tokens = Math.min(limit.capacity, bucket.tokens + count)
}

export const DAY_MS = 24 * 60 * 60 * 1000

/**
 * How many of these moments fall in the last 24 hours; the older ones are
 * dropped from the list.
 *
 * For a limit that must hold in ANY 24 hours. A bucket does not give that:
 * full at the start and refilling all day, it lets through twice its
 * capacity on the first one.
 */
export function countLastDay(times: number[], now: number): number {
  const firstRecent = times.findIndex((t) => t > now - DAY_MS)
  times.splice(0, firstRecent === -1 ? times.length : firstRecent)
  return times.length
}

/** A full bucket says nothing a missing one would not — memory stays bounded. */
function prune(buckets: Map<string, Bucket>, limit: BucketLimit, now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.tokens + refill(limit, bucket.at, now) >= limit.capacity) {
      buckets.delete(key)
    }
  }
}

/**
 * The key a budget counts by, for a visitor's address. An IPv6 visitor
 * usually owns a whole /64 — one home or one phone can hand out endlessly
 * many addresses inside it — so the first four groups of an IPv6 address
 * stand for all of it (audit, 22.12.2026). An IPv4 address is its own key.
 */
export function limitKey(ip: string): string {
  if (!ip.includes(':')) return ip
  // An IPv4-mapped address (::ffff:1.2.3.4) is still one IPv4 visitor.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped) return mapped[1]
  const groups = expandIPv6(ip)
  return groups ? `${groups.slice(0, 4).join(':')}::/64` : ip
}

/** Requests whose address nginx did not pass on share one budget. */
const UNKNOWN_ADDRESS = 'unknown address'

/**
 * What a request's budget is counted by — null: not counted.
 *
 * In production every request comes through nginx, which names the visitor.
 * One that does not is a hole in the nginx rules, not a trusted caller: until
 * 26.12.2026 it had no limit at all, and the photo addresses passed none on.
 * Now such requests share one budget, so a hole costs the forms going through
 * it, not Brevo's whole day. Without nginx (`npm run dev`) there is no address
 * to expect and nothing to protect.
 */
export function budgetKey(ip: string | null | undefined, production: boolean): string | null {
  const address = ip?.trim()
  if (address) return limitKey(address)
  return production ? UNKNOWN_ADDRESS : null
}

/** The eight 16-bit groups of an IPv6 address, or null when it does not parse. */
function expandIPv6(ip: string): string[] | null {
  const [head, tail, ...rest] = ip.split('::')
  if (rest.length > 0) return null
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const missing = 8 - left.length - right.length
  if (tail === undefined ? left.length !== 8 : missing < 1) return null
  const groups = [...left, ...Array(tail === undefined ? 0 : missing).fill('0'), ...right]
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null
  return groups.map((g) => g.toLowerCase().padStart(4, '0'))
}

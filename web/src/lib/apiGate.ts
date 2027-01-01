/**
 * The REST API is closed by default: without a school login only what the site
 * and the panel's login screen really call gets through.
 *
 * Why, when every collection has its access rules (`access.ts`): those rules
 * answer "may this person read this record", and Payload asks them late — after
 * reading the whole request into memory — and not for everything. Until
 * 26.12.2026 (audit) a visitor could `POST /api/messages` (the contact form
 * without its limit, one email each) and ask public lists with `depth=10`; a
 * participant could sort and filter dates by who is booked on them and store
 * anything in `payload-preferences`. One gate instead of a patch for each; the
 * access rules stay as they are, a second layer behind it.
 *
 * Pure functions with no Payload import, so the test runs under `node --test`.
 * The gate itself is `gatedRest.ts`.
 *
 * ⚠️ Something new that a visitor or a participant calls under `/api` must be
 * added HERE, or it answers 403 in every environment, locally too.
 */

/** Upload collections whose files are on the site (CLAUDE.md, rule 23). */
export const PUBLIC_FILES = ['media', 'gallery-photos', 'hero-wide-photos', 'hero-tall-photos']

/** Everything else a request without a school login may do, "METHOD path". */
export const PUBLIC_CALLS = [
  // The panel's own screens before login: who am I, login, a forgotten
  // password, the very first account. Logging out and refreshing must also
  // work when the session has just run out.
  'GET users/me',
  'POST users/login',
  'POST users/logout',
  'POST users/refresh-token',
  'POST users/forgot-password',
  'POST users/reset-password',
  'POST users/first-register',
  // The site: "Moje konto" or "Zaloguj się" in the header, logging out.
  'GET customers/me',
  'POST customers/logout',
  // The one-click unsubscribe that mail programs call (List-Unsubscribe).
  'POST newsletter/unsubscribe',
]

export type Verdict = 'public' | 'school' | 'unknown'

/**
 * What the request will count as INSIDE Payload: a POST carrying one of these
 * headers is served as a GET (`utilities/handleEndpoints.js`). HEAD is a GET
 * without the body.
 */
export function effectiveMethod(method: string, headers: Headers): string {
  const upper = method.toUpperCase()
  if (upper === 'HEAD') return 'GET'
  const overridden =
    headers.has('X-Payload-HTTP-Method-Override') || headers.has('X-HTTP-Method-Override')
  return upper === 'POST' && overridden ? 'GET' : upper
}

/**
 * Did another site's page send this? A browser names the sending page in
 * `Origin` on every request that changes something, and a page cannot forge it.
 * `SameSite=Lax` on the login cookie stops other sites, but not our own
 * subdomains: the browser counts them as the same site.
 *
 * Compared with the request's own Host, so no address has to be configured.
 * No `Origin` is not foreign: that is an ordinary read. Payload's own `csrf`
 * list refuses those too when the browser sends no `Sec-Fetch-Site` (Safari
 * before 16.4), which would log participants with an old phone out.
 */
export function isForeignOrigin(headers: Headers): boolean {
  const origin = headers.get('origin')
  if (origin === null) return false
  // "null" (a sandboxed frame, a local file) is not an address: foreign.
  return !URL.canParse(origin) || new URL(origin).host !== headers.get('host')?.toLowerCase()
}

/** `/api/<collection>/file/<name>` — the only addresses with a dot or a space in them. */
function isFile(segments: string[]): boolean {
  return segments.length === 3 && segments[1] === 'file' && !/[/\\]/.test(segments[2])
}

/** A photo the site shows: public, and cached by the rules in `deploy/nginx.conf`. */
export function isPhoto(segments: string[]): boolean {
  return isFile(segments) && PUBLIC_FILES.includes(segments[0])
}

/**
 * A path segment Payload could read as something else than it says. It takes a
 * record's id with `parseFloat`, so `12.pdf`, `12abc` and `1e3` all open a
 * record — and the end of the address decides whether a cache on the way keeps
 * the answer for everyone (CLAUDE.md, rule 34). Real segments are slugs, ids
 * and tokens: letters, digits, "-" and "_", and an id is digits only.
 */
function isAmbiguous(segment: string): boolean {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return true
  return /^-?\d/.test(segment) && !/^\d+$/.test(segment)
}

/**
 * - `public` — anyone;
 * - `school` — a panel account, everyone else 403;
 * - `unknown` — an address that cannot be a real one: 404 even for the school.
 */
export function judge(method: string, segments: string[]): Verdict {
  if (isFile(segments)) return method === 'GET' && isPhoto(segments) ? 'public' : 'school'
  if (PUBLIC_CALLS.includes(`${method} ${segments.join('/')}`)) return 'public'
  return segments.some(isAmbiguous) ? 'unknown' : 'school'
}

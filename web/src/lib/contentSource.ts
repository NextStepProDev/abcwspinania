/**
 * What the site shows when the database does not answer.
 *
 * - During `next build` the image is built without a database, on purpose:
 *   the page renders with the empty fallback (those pages are then removed from
 *   the image, `scripts/drop-build-time-pages.mjs`).
 * - On the running site: the last good answer to the same question, and when
 *   there is none, the error goes on. Never "empty". Until 27.12.2026 a
 *   hiccup of the database rendered an offer without courses and a footer
 *   without the phone, as an ordinary page, and Next kept it for five minutes;
 *   a course page became a 404. A thrown error is kept by nobody: Next goes on
 *   serving the last good page and tries again on the next visit.
 *
 * The answers live in this process's memory. Only what was FOUND is kept, so
 * the memory holds at most the site's own content: made-up addresses
 * (`/kursy/abc123`) find nothing.
 */
export function createContentSource(isBuild: () => boolean) {
  const lastGood = new Map<string, unknown>()

  return async function load<T>(label: string, run: () => Promise<T>, fallback: T): Promise<T> {
    try {
      const result = await run()
      if (result === null) lastGood.delete(label)
      else lastGood.set(label, result)
      return result
    } catch (error) {
      if (isBuild()) {
        // `warn`: no database is the expected state of a build.
        console.warn(`Content unavailable (${label}), rendering empty:`, error)
        return fallback
      }
      if (lastGood.has(label)) {
        console.error(`Content unavailable (${label}), serving the last good answer:`, error)
        return lastGood.get(label) as T
      }
      throw error
    }
  }
}

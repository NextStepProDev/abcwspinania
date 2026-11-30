/**
 * The calendar day IN POLAND, and the moment it begins.
 *
 * "Today" used to be the UTC day (`setUTCHours(0, 0, 0, 0)` in five places)
 * while the server runs on UTC and the school runs on Polish time. Two effects:
 * for an hour or two after Polish midnight the previous day's sessions still
 * counted as upcoming and could be booked; and a session stored as Polish
 * midnight (22:00 or 23:00 UTC the day before, older rows) dropped off the
 * lists and became unbookable on its own first day.
 *
 * Session dates are stored three ways — noon UTC (the panel's dayOnly picker),
 * UTC midnight (the seed) and Polish midnight (older rows) — and all three fall
 * on the right day in Polish time. The moment Polish midnight begins is
 * therefore the one boundary that keeps every row of today and drops every row
 * of yesterday, whichever way it was written.
 */

const polishDayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' })

/** The Polish calendar day of an instant, as `YYYY-MM-DD` (sorts as text). */
export function polishDate(instant: Date | number): string {
  return polishDayFormat.format(instant)
}

/**
 * The instant at which `now`'s Polish day began. Poland is UTC+1 or UTC+2, so
 * that midnight is 23:00 or 22:00 UTC the day before; try 22:00 and step to
 * 23:00 when 22:00 still belongs to the previous Polish day (winter). Both
 * daylight-saving switches happen at 01:00 UTC, after midnight, so neither can
 * land between the two candidates.
 */
export function startOfPolishDay(now: Date): Date {
  const [year, month, day] = polishDate(now).split('-').map(Number)
  const twoHoursBefore = Date.UTC(year, month - 1, day) - 2 * 60 * 60 * 1000
  const candidate =
    polishDate(twoHoursBefore) === polishDate(now)
      ? twoHoursBefore
      : twoHoursBefore + 60 * 60 * 1000
  return new Date(candidate)
}

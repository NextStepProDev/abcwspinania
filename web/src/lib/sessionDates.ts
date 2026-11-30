/** A calendar day in Poland, as `YYYY-MM-DD` (sorts as text). */
const polishDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' })

/**
 * A session's „Do” may be empty (one day) or any day from „Od” on — never before it. Camps span
 * several days, so only the order of the days is checked, not the hours.
 *
 * Compared as Polish calendar days: the panel's picker stores noon UTC, the seed UTC midnight and
 * older rows Polish midnight (22:00 or 23:00 UTC the day before). All three name the same day in
 * Poland, while comparing the raw instants would call some same-day pairs "earlier".
 */
export function endDateNotBeforeStart(
  value: unknown,
  { siblingData }: { siblingData?: { startDate?: unknown } },
): true | string {
  if (!value || !siblingData?.startDate) return true
  const end = Date.parse(String(value))
  const start = Date.parse(String(siblingData.startDate))
  if (Number.isNaN(end) || Number.isNaN(start)) return true
  return polishDay.format(end) >= polishDay.format(start)
    ? true
    : 'Data „Do” nie może być wcześniejsza niż „Od”.'
}

import { polishDate } from '@/lib/polishDay'

/**
 * A child's birth date typed by the parent — asked on the camp registration
 * form only for a child without a PESEL; otherwise the date comes out of the
 * number (`peselBirthDate`). Pure functions, tested under `node --test`.
 */

/** The form's three fields as "7.3.2015"; '' when all are empty. */
export function joinBirthDate(day: string, month: string, year: string): string {
  const parts = [day, month, year].map((part) => part.trim())
  return parts.some(Boolean) ? parts.join('.') : ''
}

/** As `YYYY-MM-DD`, from "7.3.2015", or null when there is no such day. */
export function parseBirthDate(raw: string): string | null {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(raw)
  if (!match) return null
  const [day, month, year] = match.slice(1).map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  // 31.04 rolls over to 1.05, so the month gives it away; a year below 100 to the 1900s.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null
  return date.toISOString().slice(0, 10)
}

/**
 * The ages let through, counted by the calendar year. Not the camp's own age
 * limit (the school decides that) — it catches this year typed by habit, and
 * the parent's own birth date.
 */
const YOUNGEST = 3
const OLDEST = 21

/** The form's message for a birth date that cannot be right, or undefined. */
export function checkChildBirthDate(raw: string, now = new Date()): string | undefined {
  if (!raw) return 'Podaj datę urodzenia dziecka.'
  const date = parseBirthDate(raw)
  if (!date) return 'Sprawdź dzień, miesiąc i rok.'
  const age = Number(polishDate(now).slice(0, 4)) - Number(date.slice(0, 4))
  if (age < YOUNGEST || age > OLDEST) return 'Sprawdź rok — to ma być data urodzenia dziecka.'
  return undefined
}

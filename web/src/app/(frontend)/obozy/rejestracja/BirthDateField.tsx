'use client'

import { useEffect, useRef, useState } from 'react'

import { inputClass, invalidClass, validClass } from '@/components/AccountFields'
import { checkChildBirthDate, joinBirthDate, parseBirthDate } from '@/lib/childBirthDate'

const PARTS = [
  { key: 'day', label: 'Dzień', maxLength: 2 },
  { key: 'month', label: 'Miesiąc', maxLength: 2 },
  { key: 'year', label: 'Rok', maxLength: 4 },
] as const

/**
 * The child's birth date as three number fields, as in enjoytheride: one text
 * field took any letters and only complained afterwards, and the browser's
 * date picker makes people click through months to reach a birth year.
 *
 * Behaves like `TextField` (AccountFields.tsx), with the three as one answer:
 * red once the person leaves the whole group, then live; `setCustomValidity`
 * sits on the part to correct, so `stopInvalidSubmit` puts the cursor there.
 */
export function BirthDateField({
  id,
  names,
  defaultValues,
  saved,
  error,
}: {
  id: string
  /** Form field names: day, month, year. */
  names: readonly [string, string, string]
  defaultValues: readonly [string, string, string]
  /** A date is stored already: three empty fields then keep it. */
  saved: boolean
  /** The server's message after a failed submit. */
  error?: string
}) {
  const [parts, setParts] = useState<readonly string[]>(defaultValues)
  const [touched, setTouched] = useState(Boolean(error))
  const [serverError, setServerError] = useState(error)
  const [previousError, setPreviousError] = useState(error)
  const group = useRef<HTMLDivElement>(null)
  const inputs = () => Array.from(group.current?.querySelectorAll('input') ?? [])

  // React resets the form after every action without an input event — see `TextField`.
  useEffect(() => {
    const form = group.current?.closest('form')
    if (!form) return
    const onReset = () =>
      setTimeout(() => {
        if (group.current) setParts(inputs().map((input) => input.value))
      })
    form.addEventListener('reset', onReset)
    return () => form.removeEventListener('reset', onReset)
  }, [])
  if (previousError !== error) {
    setPreviousError(error)
    setServerError(error)
    if (error) setTouched(true)
  }

  const [day = '', month = '', year = ''] = parts
  const value = joinBirthDate(day, month, year)
  const problem = saved && !value ? undefined : checkChildBirthDate(value)
  // A real date that is refused has the wrong year; otherwise the first gap.
  const faulty = parseBirthDate(value) ? 2 : !day ? 0 : !month ? 1 : year.length < 4 ? 2 : 0

  useEffect(() => {
    inputs().forEach((input, i) => input.setCustomValidity(i === faulty ? (problem ?? '') : ''))
  }, [problem, faulty])

  const shownError = serverError ?? (touched ? problem : undefined)
  const passes = touched && !shownError && value !== ''
  const describedBy = [saved && `${id}-hint`, shownError && `${id}-error`].filter(Boolean).join(' ')

  return (
    <div
      ref={group}
      role="group"
      aria-labelledby={`${id}-label`}
      className="flex flex-col gap-1.5"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget) && value) setTouched(true)
      }}
    >
      <span id={`${id}-label`} className="font-medium">
        Data urodzenia dziecka {!saved && <span aria-hidden="true">*</span>}
      </span>
      {/* The small labels go under the boxes, so these stand level with the
          height field next to them. */}
      <div className="grid max-w-xs grid-cols-[1fr_1fr_1.4fr] gap-3">
        {PARTS.map(({ key, label, maxLength }, i) => (
          <label key={key} className="flex min-w-0 flex-col gap-1 text-sm text-rock-600">
            <input
              name={names[i]}
              type="text"
              inputMode="numeric"
              maxLength={maxLength}
              required={!saved}
              autoComplete="off"
              defaultValue={defaultValues[i]}
              onChange={(e) => {
                // Digits only: a letter does not appear at all.
                const digits = e.target.value.replace(/\D/g, '')
                if (digits !== e.target.value) e.target.value = digits
                setParts((before) => before.map((part, n) => (n === i ? digits : part)))
                setServerError(undefined)
              }}
              onInvalid={() => setTouched(true)}
              aria-describedby={describedBy || undefined}
              aria-invalid={shownError ? true : undefined}
              className={`${shownError ? invalidClass : passes ? validClass : inputClass} text-base`}
            />
            {label}
          </label>
        ))}
      </div>
      {saved && (
        <p id={`${id}-hint`} className="text-sm text-rock-600">
          Data jest już zapisana. Wpisz ją tylko wtedy, gdy trzeba ją poprawić.
        </p>
      )}
      {shownError && (
        <p id={`${id}-error`} className="text-sm text-error">
          {shownError}
        </p>
      )}
    </div>
  )
}

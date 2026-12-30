'use client'

import { DateTimeField, useFormFields } from '@payloadcms/ui'
import type { DateFieldClientComponent } from 'payload'

import { endCalendarOpensOn } from '@/lib/sessionDates'

/**
 * "Do" — Payload's own date field that knows about "Od": its calendar opens on
 * the month the session starts in, not on today's (Krzysiek, 30.12.2026), and
 * the days before the start cannot be picked. The save refuses those too
 * (`endDateNotBeforeStart`); here the school sees it before clicking.
 *
 * `openToDate` wins over the chosen day, so it is given only when "Do" is empty
 * or left behind by a new "Od" (`endCalendarOpensOn`).
 */
export const EndDateField: DateFieldClientComponent = (props) => {
  const start = useFormFields(([fields]) => fields?.startDate?.value)
  const end = useFormFields(([fields]) => fields?.endDate?.value)
  const from = start ? new Date(start as string) : null
  if (!from || Number.isNaN(from.getTime())) return <DateTimeField {...props} />

  const { admin } = props.field
  const picker = admin?.date as { overrides?: object } | undefined
  const date = {
    ...picker,
    overrides: { ...picker?.overrides, minDate: from, openToDate: endCalendarOpensOn(start, end) },
  }
  return (
    <DateTimeField
      {...props}
      field={{ ...props.field, admin: { ...admin, date } as typeof admin }}
    />
  )
}

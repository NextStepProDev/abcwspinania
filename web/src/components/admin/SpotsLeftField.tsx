'use client'

import { NumberField, useFormFields } from '@payloadcms/ui'
import type { NumberFieldClientComponent } from 'payload'

/**
 * "Wolne miejsca" — Payload's own number field, locked while the session has
 * a capacity: the site then counts the places from the bookings, and a number
 * typed here changed nothing for the next person signing up (`Sessions.ts`).
 */
export const SpotsLeftField: NumberFieldClientComponent = (props) => {
  const capacity = useFormFields(([fields]) => fields?.capacity?.value)
  if (typeof capacity !== 'number') return <NumberField {...props} />
  return (
    <NumberField
      {...props}
      readOnly
      field={{
        ...props.field,
        admin: {
          ...props.field.admin,
          description:
            'Liczy się samo po zapisaniu: liczba miejsc minus osoby w „Zapisach”. Masz kogoś spoza strony? Dopisz go w „Zapisach”.',
        } as typeof props.field.admin,
      }}
    />
  )
}

'use client'

import { SaveButton, useDocumentInfo, useFormFields, useOperation } from '@payloadcms/ui'

import { addressChangeQuestion } from '@/lib/addressQuestion'

/**
 * Payload's own "Zapisz", which first asks about a changed email address
 * (`lib/addressQuestion.ts` says why). Used by participants and bookings.
 *
 * The question is asked on the way DOWN to the button: Payload's Cmd+S clicks
 * the same button, so it passes here too, and the button itself stays theirs.
 */
export function AddressCheckSaveButton() {
  const { collectionSlug } = useDocumentInfo()
  const operation = useOperation()
  const from = useFormFields(([fields]) => fields?.email?.initialValue)
  const to = useFormFields(([fields]) => fields?.email?.value)
  const kind = useFormFields(([fields]) => fields?.kind?.value)

  function ask(event: React.MouseEvent) {
    // A new record sends nothing on saving, and its address was just typed in.
    if (operation !== 'update') return
    const record =
      collectionSlug === 'customers' ? 'account' : kind === 'course' ? 'course' : 'camp'
    const question = addressChangeQuestion(record, from, to)
    if (!question || window.confirm(question)) return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div onClickCapture={ask}>
      <SaveButton />
    </div>
  )
}

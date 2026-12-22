'use client'

import { useActionState, useId } from 'react'

import { FormAlert, TextLink } from '@/components/AccountForm'
import { SubmitButton, TextField } from '@/components/AccountFields'
import { confirmAddress, type FormState } from '../actions'

const INITIAL: FormState<{ password?: string }> = { status: 'idle' }

export function ConfirmAddressForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(confirmAddress, INITIAL)
  const id = useId()

  return (
    <form action={action} noValidate className="flex flex-col gap-5">
      {state.message && <FormAlert>{state.message}</FormAlert>}
      <input type="hidden" name="token" value={token} />
      <TextField
        id={`${id}-password`}
        name="password"
        label="Hasło"
        type="password"
        required
        autoComplete="current-password"
        error={state.errors?.password}
      />
      <SubmitButton pending={pending} label="Potwierdź i zaloguj" busyLabel="Sprawdzam…" />
      <p className="text-rock-600">
        Nie pamiętasz hasła albo jeszcze go nie masz?{' '}
        <TextLink href="/konto/nie-pamietam-hasla">Ustaw nowe</TextLink> — to też potwierdzi adres.
      </p>
    </form>
  )
}

import { ValidationError, type CollectionBeforeOperationHook } from 'payload'

/**
 * A minimum password length on an auth collection. Payload's own is 3 characters.
 */
export function refuseShortPassword(collection: string, min: number, password: unknown): void {
  if (typeof password !== 'string' || !password || password.length >= min) return
  throw new ValidationError({
    collection,
    errors: [{ path: 'password', message: `Hasło musi mieć co najmniej ${min} znaków.` }],
  })
}

/**
 * The same minimum for the emailed reset link. It needs a hook of its own:
 * `beforeValidate` gets the account there WITHOUT the new password
 * (`auth/operations/resetPassword.js`), so a check in it never fired.
 */
export function minimumOnReset(collection: string, min: number): CollectionBeforeOperationHook {
  return ({ args, operation }) => {
    if (operation === 'resetPassword') {
      refuseShortPassword(
        collection,
        min,
        (args as { data?: { password?: unknown } }).data?.password,
      )
    }
    return args
  }
}

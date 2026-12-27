/**
 * Errors as they may be written to the log: what failed and where, never the
 * data it failed on.
 *
 * A failed database write carries every value of the row — Drizzle puts them in
 * the message (`params: …`), Postgres in `detail` ("Failing row contains …").
 * For the camp registration form that is a child's PESEL and health, which we
 * promise to delete a month after the camp, and no log knows about that promise
 * (audit, 26.12.2026; seen on a local copy the next day). The logs of the
 * Migrate workflow are public on top of that.
 *
 * Two places apply it, so no `console.error` has to remember:
 * `installSafeConsole()` at the server's start (`instrumentation.ts` — it
 * covers what Next itself logs too) and `safeLogger` in `payload.config.ts`.
 * Not in `next dev`, where the full error is what the developer needs and the
 * data is made up.
 *
 * What is kept is a LIST (`KEPT`), not everything minus the known culprits: a
 * library may add a new property with values in it any day.
 */

const KEPT = [
  // Postgres and Node
  'code',
  'severity',
  'schema',
  'table',
  'column',
  'constraint',
  'routine',
  'errno',
  'syscall',
  // Payload and Next
  'status',
  'statusCode',
  'digest',
] as const

const MAX_DEPTH = 4
const TEXT_KEYS = new Set(['err', 'error', 'errors', 'cause', 'message', 'msg'])

/** `insert into "camp_registrations"` out of a whole query; a schema change stays readable. */
function querySummary(sql: string): string {
  const query = sql.trimStart()
  // No visitor's data in these, and a failed migration is debugged from them.
  if (/^(alter|create|drop)\s/i.test(query)) return query.split('\nparams:')[0]!.slice(0, 300)
  const write = /^(insert into|update|delete from)\s+("[^"]+"(?:\."[^"]+")?)/i.exec(query)
  if (write) return `${write[1]!.toLowerCase()} ${write[2]}`
  const read = /^select\b[\s\S]*?\sfrom\s+("[^"]+"(?:\."[^"]+")?)/i.exec(query)
  return read ? `select from ${read[1]}` : (/^\w+/.exec(query)?.[0] ?? '')
}

/**
 * A message without the values: a query down to its table, and then whatever
 * still looks like a PESEL (or a phone number), a one-time link or an address.
 */
export function safeText(text: string): string {
  const at = text.indexOf('Failed query:')
  const short =
    at === -1
      ? text
      : `${text.slice(0, at)}Failed query: ${querySummary(text.slice(at + 'Failed query:'.length))}`
  return short
    .replace(/(?<!\d)\d{11}(?!\d)/g, '[number]')
    .replace(/(?<![0-9a-f])[0-9a-f]{32,}(?![0-9a-f])/gi, '[token]')
    .replace(/[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[a-z]{2,}/gi, '[email]')
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** An error made elsewhere (another realm, a copy) counts as well as an `instanceof`. */
const isErrorLike = (value: unknown): value is Record<string, unknown> =>
  value instanceof Error ||
  (isObject(value) && typeof value.message === 'string' && typeof value.stack === 'string')

function safeMessage(error: Record<string, unknown>): string {
  const message = safeText(String(error.message ?? ''))
  // Postgres class 22, "data exception": the message quotes the value itself
  // (`invalid input syntax for type integer: "…"`).
  return typeof error.code === 'string' && /^22[0-9A-Z]{3}$/.test(error.code)
    ? message.replace(/"[\s\S]*"/, '"…"')
    : message
}

function safeCopy(error: Record<string, unknown>, depth: number): Error {
  const message = safeMessage(error)
  const name = typeof error.name === 'string' && error.name ? error.name : 'Error'
  const copy = new Error(message) as Error & Record<string, unknown>
  Object.defineProperty(copy, 'name', { value: name, enumerable: false })

  // The stack begins with the message, values included: only the frames after it.
  const stack = String(error.stack ?? '')
  const original = String(error.message ?? '')
  const after = original && stack.includes(original) ? stack.indexOf(original) + original.length : 0
  const frames = stack
    .slice(after)
    .split('\n')
    .filter((line) => /^\s+at .*(:\d+:\d+\)?|<anonymous>\)?|\(native\))$/.test(line))
  copy.stack = [`${name}: ${message}`, ...frames].join('\n')

  for (const key of KEPT) {
    const value = error[key]
    if (typeof value === 'string') copy[key] = safeText(value)
    else if (typeof value === 'number') copy[key] = value
  }
  // Payload's ValidationError: which fields, without what was in them.
  const invalid = isObject(error.data) ? error.data.errors : undefined
  if (Array.isArray(invalid)) {
    copy.fields = invalid
      .map((e) => (isObject(e) && typeof e.path === 'string' ? e.path : '?'))
      .join(', ')
  }
  // Payload's logger prints a cause's text but drops its properties, and for a
  // database error the code sits only there.
  const reason = isObject(error.cause) ? error.cause.code : undefined
  if (copy.code === undefined && typeof reason === 'string') copy.code = safeText(reason)
  if (depth < MAX_DEPTH) {
    if (error.cause !== undefined) {
      Object.defineProperty(copy, 'cause', {
        value: safeForLog(error.cause, depth + 1),
        enumerable: false,
      })
    }
    if (Array.isArray(error.errors)) copy.errors = safeForLog(error.errors, depth + 1)
  }
  return copy
}

/** One argument of a log call. Everything but errors (and text) passes through. */
export function safeForLog(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return safeText(value)
  if (isErrorLike(value)) return safeCopy(value, depth)
  if (!isObject(value) || depth >= MAX_DEPTH) return isObject(value) ? '[object]' : value
  if (Array.isArray(value)) return value.map((item) => safeForLog(item, depth + 1))
  // An error under any name, and the lists and texts of a bulk operation
  // (`{ errors: [{ id, message }] }`).
  const entries = Object.entries(value)
  const unsafe = entries.filter(([key, item]) => isErrorLike(item) || TEXT_KEYS.has(key))
  if (unsafe.length === 0) return value
  return {
    ...value,
    ...Object.fromEntries(unsafe.map(([key, item]) => [key, safeForLog(item, depth + 1)])),
  }
}

/** Off only in `next dev`. */
const redacting = () => process.env.NODE_ENV !== 'development'

const INSTALLED = Symbol.for('abc.safeConsole')

/**
 * Puts `safeForLog` in front of `console.error` and `console.warn` for the
 * whole process. Not a helper to call: one forgotten call is a leak, and Next
 * logs an error thrown by a page on its own.
 */
export function installSafeConsole(target: Console = console): void {
  const marked = target as Console & { [INSTALLED]?: true }
  if (marked[INSTALLED] || !redacting()) return
  marked[INSTALLED] = true
  for (const method of ['error', 'warn'] as const) {
    const original = target[method].bind(target)
    target[method] = (...args: unknown[]) => original(...args.map((arg) => safeForLog(arg)))
  }
}

/**
 * The same for Payload's logger (pino), as its `logMethod` hook. A hook and not
 * a serializer for `err`: called without a text, pino takes the error's MESSAGE
 * as the text before any serializer runs.
 */
export function safeLogMethod(
  this: unknown,
  args: unknown[],
  method: (...args: unknown[]) => void,
): void {
  method.apply(this, redacting() ? args.map((arg) => safeForLog(arg)) : args)
}

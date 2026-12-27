import assert from 'node:assert/strict'
import test from 'node:test'
import { inspect } from 'node:util'

import { DrizzleQueryError } from 'drizzle-orm/errors'
import { pino } from 'pino'

import { installSafeConsole, safeForLog, safeLogMethod, safeText } from '@/lib/logSafe'

const PESEL = '15230701232'
const HEALTH = 'Astma, orzechy'
const SECRET = new RegExp(`${PESEL}|Astma|orzechy|Zosia`)

/** What a refused insert of the registration form really looks like. */
function failedInsert(): Error {
  const cause = Object.assign(
    new Error('new row for relation "camp_registrations" violates check constraint "height"'),
    {
      code: '23514',
      severity: 'ERROR',
      table: 'camp_registrations',
      constraint: 'height',
      detail: `Failing row contains (1, Zosia, ${PESEL}, ${HEALTH}).`,
      where: `unnamed portal parameter $2 = '${PESEL}'`,
    },
  )
  return new DrizzleQueryError(
    'insert into "camp_registrations" ("id", "pesel") values (default, $1)',
    ['Zosia', PESEL, `${HEALTH}\n    at home (x.js:1:1)`],
    cause,
  )
}

test('a refused write is logged with the table and the reason, without the row', () => {
  assert.match(inspect(failedInsert()), SECRET, 'the raw error does carry it')
  const text = inspect(safeForLog(failedInsert()), { depth: 10, showHidden: true })
  assert.doesNotMatch(text, SECRET)
  assert.match(text, /insert into "camp_registrations"/)
  assert.match(text, /23514/)
  assert.match(text, /violates check constraint "height"/)
  assert.match(text, /logSafe\.test\.ts/, 'the stack still says where')
})

test('the error is found wherever a log call puts it', () => {
  const holders = [
    { err: failedInsert() },
    { reason: failedInsert(), attempt: 2 },
    { errors: [{ id: 7, message: failedInsert().message }] },
    [failedInsert()],
    Object.assign(new Error('outer'), { cause: failedInsert() }),
    new AggregateError([failedInsert()], 'several'),
    `Error running migration x. ${failedInsert().message}`,
  ]
  for (const holder of holders) {
    const text = inspect(safeForLog(holder), { depth: 10, showHidden: true })
    assert.doesNotMatch(text, SECRET)
    assert.match(text, /camp_registrations/)
  }
})

test('a bad value quoted by Postgres itself is cut out', () => {
  const error = Object.assign(new Error('invalid input syntax for type integer: "Zosia"'), {
    code: '22P02',
  })
  const text = inspect(safeForLog(error))
  assert.doesNotMatch(text, SECRET)
  assert.match(text, /invalid input syntax for type integer/)
})

test('a validation error names the fields', () => {
  const error = Object.assign(new Error('The following field is invalid: PESEL'), {
    name: 'ValidationError',
    status: 400,
    data: { errors: [{ path: 'pesel', message: 'x', value: PESEL }] },
  })
  const text = inspect(safeForLog(error))
  assert.doesNotMatch(text, SECRET)
  assert.match(text, /fields: 'pesel'/)
})

test('text loses numbers, one-time links and addresses; ordinary text stays', () => {
  assert.equal(safeText(`PESEL ${PESEL}.`), 'PESEL [number].')
  assert.equal(safeText(`?token=${'0a'.repeat(32)}`), '?token=[token]')
  assert.equal(safeText('to <jan.k@example.com> failed'), 'to <[email]> failed')
  for (const plain of [
    'Sent 3 registration form reminder(s)',
    'Broadcast 1764500000000 failed at 2026-12-27T10:00:00.000Z',
    'connect ECONNREFUSED 127.0.0.1:5432',
  ]) {
    assert.equal(safeText(plain), plain)
  }
})

test('a schema change stays readable: a failed migration is debugged from it', () => {
  const sql = 'ALTER TABLE "x" ADD COLUMN "y" integer'
  assert.equal(safeText(`Failed query: ${sql}\nparams: `), `Failed query: ${sql}`)
})

test('what is not an error passes through untouched', () => {
  const plain = { by: 'x', erased: { bookings: 2 } }
  assert.equal(safeForLog(plain), plain)
  assert.equal(safeForLog(7), 7)
  assert.equal(safeForLog(null), null)
  assert.equal(safeForLog(undefined), undefined)
})

test('an error that contains itself does not hang the log', () => {
  const error = new Error('loop') as Error & { cause?: unknown }
  error.cause = error
  assert.match(inspect(safeForLog(error)), /loop/)
})

test('the console is covered once, with nothing to remember at the call', () => {
  const lines: string[] = []
  const write = (...args: unknown[]) => void lines.push(args.map((a) => inspect(a)).join(' '))
  const fake = { error: write, warn: write } as unknown as Console
  installSafeConsole(fake)
  installSafeConsole(fake)
  fake.error('Failed to store a camp registration form:', failedInsert())
  fake.warn(failedInsert())
  assert.equal(lines.length, 2)
  assert.doesNotMatch(lines.join('\n'), SECRET)
})

test('Payload’s logger is covered, also when it is given the error alone', () => {
  const lines: string[] = []
  const logger = pino(
    { hooks: { logMethod: safeLogMethod as never } },
    { write: (line: string) => void lines.push(line) },
  )
  logger.error({ err: failedInsert() }, 'Failed to recount session spots')
  logger.error({ err: failedInsert() })
  logger.error(failedInsert())
  logger.error({ err: failedInsert(), msg: `Error running migration. ${failedInsert().message}` })
  assert.equal(lines.length, 4)
  assert.doesNotMatch(lines.join('\n'), SECRET)
  assert.match(lines[0]!, /Failed to recount session spots/)
  assert.match(lines[1]!, /23514/)
})

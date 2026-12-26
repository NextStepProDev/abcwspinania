import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import ts from 'typescript'

/**
 * A database call made during a save must carry that save's `req`.
 *
 * Payload wraps a save in a transaction, which holds one of the pool's ten
 * connections. A call without `req` runs OUTSIDE it, on a second connection —
 * it works in every test with one person, and with ten sign-ups at the same
 * moment each waits for a connection the others hold: the site stood still
 * until a restart (measured 26.12.2026, two reads in `Sessions.ts`). Neither
 * types nor lint can see the difference, so this reads the source.
 */

const SRC = path.resolve(import.meta.dirname, '..')

/** Not database calls. */
const NOT_THE_DATABASE = /^(logger\.\w+|sendEmail)$/

/**
 * Opens a transaction only to hold the queue's lock for a whole tick; the
 * emails are saved one by one through other connections, on purpose.
 */
const HOLDS_ONLY_A_LOCK = new Set(['processBroadcasts'])

interface Call {
  where: string
  hasReq: boolean
}

/** `find`, `db.updateMany`… when the call is `payload.…()` or `x.payload.…()`. */
function payloadMethod(call: ts.CallExpression): string | null {
  const names: string[] = []
  let node: ts.Expression = call.expression
  while (ts.isPropertyAccessExpression(node)) {
    if (node.name.text === 'payload') return names.join('.') || null
    names.unshift(node.name.text)
    node = node.expression
  }
  return ts.isIdentifier(node) && node.text === 'payload' && names.length ? names.join('.') : null
}

function passesReq(call: ts.CallExpression): boolean {
  const [options] = call.arguments
  return (
    options !== undefined &&
    ts.isObjectLiteralExpression(options) &&
    options.properties.some(
      (p) => p.name !== undefined && ts.isIdentifier(p.name) && p.name.text === 'req',
    )
  )
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
}

function databaseCalls(root: ts.Node, source: ts.SourceFile): Call[] {
  const calls: Call[] = []
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const method = payloadMethod(node)
      if (method && !NOT_THE_DATABASE.test(method)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
        calls.push({
          where: `${path.relative(SRC, source.fileName)}:${line + 1} payload.${method}()`,
          hasReq: passesReq(node),
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return calls
}

/** Named functions of a file, `const f = async () => {}` included. */
function functionsOf(source: ts.SourceFile): { name: string; node: ts.Node }[] {
  const found: { name: string; node: ts.Node }[] = []
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      found.push({ name: statement.name.text, node: statement })
    } else if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer) {
          found.push({ name: d.name.text, node: d.initializer })
        }
      }
    }
  }
  return found
}

function filesIn(directory: string): string[] {
  return readdirSync(path.join(SRC, directory))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => path.join(SRC, directory, name))
}

test('every database call in a collection or global hook passes req', () => {
  const calls = [...filesIn('collections'), ...filesIn('globals')].flatMap((file) => {
    const source = parse(file)
    return databaseCalls(source, source)
  })
  // The scan itself: were it to match nothing, it would pass forever.
  assert.ok(calls.length >= 9, `only ${calls.length} calls found — has the code style changed?`)
  assert.deepEqual(
    calls.filter((c) => !c.hasReq).map((c) => c.where),
    [],
  )
})

test('every database call inside a transaction of ours passes its req', () => {
  const transactions = filesIn('lib').flatMap((file) => {
    const source = parse(file)
    return functionsOf(source)
      .filter(({ node }) => /\binitTransaction\(/.test(node.getText(source)))
      .map(({ name, node }) => ({ name, calls: databaseCalls(node, source) }))
  })
  assert.deepEqual(
    transactions.map((t) => t.name).sort(),
    ['createBooking', 'createCampBookings', 'processBroadcasts', 'saveRegistration', 'sendHandler'],
    'a new transaction: check it here, then add it to this list',
  )
  assert.deepEqual(
    transactions
      .filter((t) => !HOLDS_ONLY_A_LOCK.has(t.name))
      .flatMap((t) => t.calls.filter((c) => !c.hasReq).map((c) => c.where)),
    [],
  )
})

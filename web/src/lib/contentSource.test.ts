import assert from 'node:assert/strict'
import test, { mock } from 'node:test'

import { createContentSource } from '@/lib/contentSource'

const down = () => Promise.reject(new Error('connect ECONNREFUSED'))

test.beforeEach(() => {
  mock.method(console, 'error', () => {})
  mock.method(console, 'warn', () => {})
})
test.afterEach(() => mock.restoreAll())

test('the build has no database: the page renders empty', async () => {
  const load = createContentSource(() => true)
  assert.deepEqual(await load('courses', down, []), [])
})

test('on the running site an outage is never an empty offer', async () => {
  const load = createContentSource(() => false)
  await assert.rejects(load('courses', down, []), /ECONNREFUSED/)
  await load('courses', async () => ['Kurs skalny'], [])
  assert.deepEqual(await load('courses', down, []), ['Kurs skalny'])
  await assert.rejects(load('camps', down, []), 'another question has its own answer')
})

test('the newest answer is the one served, an empty list included', async () => {
  const load = createContentSource(() => false)
  await load<string[]>('sessions', async () => ['maj'], [])
  await load<string[]>('sessions', async () => [], [])
  assert.deepEqual(await load<string[]>('sessions', down, ['x']), [])
})

test('a course that is gone does not come back during an outage', async () => {
  const load = createContentSource(() => false)
  await load<string | null>('course/a', async () => 'A', null)
  assert.equal(await load<string | null>('course/a', async () => null, null), null)
  await assert.rejects(load('course/a', down, null))
})

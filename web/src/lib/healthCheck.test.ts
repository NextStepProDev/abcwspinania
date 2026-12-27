import assert from 'node:assert/strict'
import test from 'node:test'

import { createHealthCheck } from '@/lib/healthCheck'

test('an answer is health, an error is not, and neither is remembered', async () => {
  let up = true
  const healthy = createHealthCheck(async () => {
    if (!up) throw new Error('connect ECONNREFUSED')
  }, 1000)
  assert.equal(await healthy(), true)
  up = false
  assert.equal(await healthy(), false)
  up = true
  assert.equal(await healthy(), true)
})

test('a database that hangs is asked once, however many callers wait', async () => {
  let asked = 0
  let release = () => {}
  const healthy = createHealthCheck(() => {
    asked += 1
    return new Promise<void>((resolve) => (release = resolve))
  }, 20)
  assert.deepEqual(await Promise.all(Array.from({ length: 50 }, healthy)), Array(50).fill(false))
  assert.equal(await healthy(), false)
  assert.equal(asked, 1)
  release()
  await new Promise((resolve) => setTimeout(resolve, 5))
  const next = healthy()
  await Promise.resolve()
  release()
  assert.equal(await next, true)
  assert.equal(asked, 2)
})

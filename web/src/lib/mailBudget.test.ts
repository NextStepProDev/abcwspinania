import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import type { Payload } from 'payload'

import {
  countMail,
  forgetSentMail,
  MAIL_CEILINGS,
  mailLeft,
  NEWSLETTER_DAILY,
  newsletterRoom,
  SHARED_DAILY,
  takeMail,
  takeMailFor,
  VISITOR_DAILY,
  type BudgetKind,
} from '@/lib/mailBudget'

/** A database in which `broadcasts` emails of the last day went out, the first at `oldest`. */
function database(broadcasts = 0, oldest = new Date()): Payload {
  return {
    count: async () => ({ totalDocs: broadcasts }),
    find: async () => ({ docs: broadcasts ? [{ sentAt: oldest.toISOString() }] : [] }),
    logger: { warn: () => undefined },
  } as unknown as Payload
}

async function takeAll(payload: Payload, kind: BudgetKind, tries = 300): Promise<number> {
  let taken = 0
  for (let i = 0; i < tries; i++) if (await takeMail(payload, kind)) taken += 1
  return taken
}

beforeEach(() => forgetSentMail())

test('one kind used up does not close the others', async () => {
  const payload = database()
  assert.equal(await takeAll(payload, 'newsletter'), MAIL_CEILINGS.newsletter)
  assert.equal(await mailLeft(payload, 'newsletter'), false)
  assert.equal(await takeMail(payload, 'password'), true)
})

test('one visitor cannot take a whole ceiling, of one kind or of several', async () => {
  const payload = database()
  let taken = 0
  for (let i = 0; i < 100; i++)
    if (await takeMailFor('1.2.3.4', payload, i % 2 ? 'password' : 'account')) taken += 1
  assert.equal(taken, VISITOR_DAILY)
  assert.ok(VISITOR_DAILY < Math.min(...Object.values(MAIL_CEILINGS)))
  assert.equal(await takeMailFor('5.6.7.8', payload, 'password'), true, 'others go on')
})

test('all kinds and the broadcasts together leave a hundred for bookings', async () => {
  const kinds = Object.keys(MAIL_CEILINGS) as BudgetKind[]
  for (const broadcasts of [0, 60, NEWSLETTER_DAILY]) {
    forgetSentMail()
    const payload = database(broadcasts)
    let taken = 0
    for (const kind of kinds) taken += await takeAll(payload, kind)
    assert.equal(taken + broadcasts, SHARED_DAILY, `with ${broadcasts} broadcasts`)
  }
  assert.ok(SHARED_DAILY + 100 <= 300)
})

test('requests at the same moment cannot share the last email', async () => {
  const payload = database()
  const answers = await Promise.all(Array.from({ length: 90 }, () => takeMail(payload, 'account')))
  assert.equal(answers.filter(Boolean).length, MAIL_CEILINGS.account)
})

test('the ceiling holds in any 24 hours, and opens when they have passed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T10:00:00Z') })
  const payload = database()
  assert.equal(await takeAll(payload, 'contact'), MAIL_CEILINGS.contact)
  // Midnight changes nothing: 23 hours later it is still the same day's worth.
  t.mock.timers.setTime(Date.parse('2026-12-28T09:00:00Z'))
  assert.equal(await takeMail(payload, 'contact'), false)
  t.mock.timers.setTime(Date.parse('2026-12-28T10:00:01Z'))
  assert.equal(await takeAll(payload, 'contact'), MAIL_CEILINGS.contact)
})

test('the newsletter: what is left today, and when to go on', async () => {
  assert.deepEqual(await newsletterRoom(database()), { left: NEWSLETTER_DAILY, nextAt: null })
  assert.equal((await newsletterRoom(database(140))).left, 10)

  const oldest = new Date(Date.now() - 3 * 3_600_000)
  const full = await newsletterRoom(database(NEWSLETTER_DAILY, oldest))
  assert.equal(full.left, 0)
  // Twenty-one hours from now: a day after the first of them.
  assert.equal(full.nextAt!.getTime(), oldest.getTime() + 24 * 3_600_000 + 1000)

  // Visitors' emails come out of the same pool.
  for (let i = 0; i < 80; i++) countMail('account')
  assert.equal((await newsletterRoom(database())).left, SHARED_DAILY - 80)
  // … and may take all of it: then look again in an hour, not a day.
  for (let i = 0; i < 120; i++) countMail('account')
  const none = await newsletterRoom(database())
  assert.equal(none.left, 0)
  assert.ok(none.nextAt!.getTime() - Date.now() <= 3_600_000)
})

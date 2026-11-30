import test from 'node:test'
import assert from 'node:assert/strict'

import { endDateNotBeforeStart } from '@/lib/sessionDates'

const MESSAGE = 'Data „Do” nie może być wcześniejsza niż „Od”.'
const check = (startDate: unknown, endDate: unknown) =>
  endDateNotBeforeStart(endDate, { siblingData: { startDate } })

test('an empty end date is a one-day session', () => {
  assert.equal(check('2027-06-26T12:00:00.000Z', null), true)
  assert.equal(check('2027-06-26T12:00:00.000Z', undefined), true)
})

test('a camp may end on a later day', () => {
  assert.equal(check('2027-06-26T12:00:00.000Z', '2027-07-03T12:00:00.000Z'), true)
})

test('the same day as the start is fine', () => {
  assert.equal(check('2027-06-26T12:00:00.000Z', '2027-06-26T12:00:00.000Z'), true)
})

test('an end before the start is refused', () => {
  assert.equal(check('2027-06-26T12:00:00.000Z', '2027-06-25T12:00:00.000Z'), MESSAGE)
})

/**
 * The panel's picker stores noon UTC, the seed stores UTC midnight and older rows Polish midnight
 * (22:00 or 23:00 UTC the day before). The comparison is by Polish calendar day, so all three agree.
 */
test('days are compared in Poland whatever hour the date was stored at', () => {
  // 26 June as Polish midnight vs 26 June at noon UTC: the same day.
  assert.equal(check('2027-06-26T12:00:00.000Z', '2027-06-25T22:00:00.000Z'), true)
  // 26 June at UTC midnight vs 25 June at noon UTC: a day earlier.
  assert.equal(check('2027-06-26T00:00:00.000Z', '2027-06-25T12:00:00.000Z'), MESSAGE)
})

test('a start date not yet picked leaves the end alone (the start field reports itself)', () => {
  assert.equal(check(undefined, '2027-06-25T12:00:00.000Z'), true)
})

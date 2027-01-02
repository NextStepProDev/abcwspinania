import test from 'node:test'
import assert from 'node:assert/strict'

import { checkChildBirthDate, joinBirthDate, parseBirthDate } from '@/lib/childBirthDate'

test('three fields make one date, with or without the leading zero', () => {
  assert.equal(parseBirthDate(joinBirthDate('7', '3', '2015')), '2015-03-07')
  assert.equal(parseBirthDate(joinBirthDate('07', ' 03 ', '2015')), '2015-03-07')
  assert.equal(parseBirthDate('29.02.2016'), '2016-02-29')
})

test('three empty fields are no answer, one filled is a wrong one', () => {
  assert.equal(joinBirthDate('', ' ', ''), '')
  assert.match(checkChildBirthDate(joinBirthDate('', '', '')) ?? '', /Podaj/)
  for (const [day, month, year] of [
    ['7', '', ''],
    ['', '3', '2015'],
    ['7', '3', '15'],
    ['ab', '3', '2015'],
  ] as const)
    assert.match(checkChildBirthDate(joinBirthDate(day, month, year)) ?? '', /Sprawdź dzień/)
})

test('a day that does not exist is no date, and neither is half of one', () => {
  for (const typed of [
    '31.04.2015',
    '29.02.2015',
    '0.03.2015',
    '7.13.2015',
    '7.03.15',
    '7.03',
    'x',
  ])
    assert.equal(parseBirthDate(typed), null, typed)
  assert.equal(parseBirthDate('7.03.0015'), null, 'a year below 100')
  assert.equal(parseBirthDate('2015-03-07'), null, 'only day first — never guessed')
})

test('this year typed by habit and the parent’s own date are caught', () => {
  const now = new Date('2027-01-02T12:00:00Z')
  assert.equal(checkChildBirthDate('7.03.2015', now), undefined)
  assert.equal(checkChildBirthDate('31.12.2024', now), undefined, 'the youngest')
  assert.equal(checkChildBirthDate('1.01.2006', now), undefined, 'the oldest')
  for (const typed of ['7.03.2027', '1.01.2025', '31.12.2005', '12.06.1984', '7.03.2115'])
    assert.match(checkChildBirthDate(typed, now) ?? '', /Sprawdź rok/, typed)
  assert.match(checkChildBirthDate('', now) ?? '', /Podaj/)
  assert.match(checkChildBirthDate('31.04.2015', now) ?? '', /Sprawdź dzień/)
})

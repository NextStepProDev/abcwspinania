import assert from 'node:assert/strict'
import test from 'node:test'

import { addressChangeQuestion } from '@/lib/addressQuestion'

test('a changed address is shown in the question, with what goes to it', () => {
  const camp = addressChangeQuestion('camp', 'jan@x.pl', ' Jan@Y.pl ')
  assert.match(camp ?? '', /\njan@y\.pl\n/)
  assert.match(camp ?? '', /danymi dziecka/)
  assert.match(addressChangeQuestion('account', 'jan@x.pl', 'jan@y.pl') ?? '', /hasło do konta/)
  // A course has no form: the question must not speak of a child.
  assert.doesNotMatch(addressChangeQuestion('course', 'jan@x.pl', 'jan@y.pl') ?? '', /dziec/)
  // A phone booking that gets its first address.
  assert.ok(addressChangeQuestion('camp', null, 'jan@y.pl'))
})

test('nothing is asked when no other address will be written to', () => {
  assert.equal(addressChangeQuestion('camp', 'jan@x.pl', ' JAN@x.pl'), null)
  assert.equal(addressChangeQuestion('camp', 'jan@x.pl', ''), null)
  assert.equal(addressChangeQuestion('camp', undefined, undefined), null)
})

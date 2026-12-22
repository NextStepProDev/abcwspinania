import test from 'node:test'
import assert from 'node:assert/strict'

import { checkName } from '@/lib/validation'

test('a name with a web or e-mail address is refused — letters and dots alone are not enough', () => {
  assert.ok(checkName('www.bank.pl'), 'www. address passed as a name')
  assert.ok(checkName('Anna.pl'), 'a domain ending passed as a name')
  assert.ok(checkName('Jan.com'), 'a domain ending passed as a name')
})

test('ordinary names stay accepted', () => {
  for (const name of ['Anna-Maria', "O'Brien", 'St. Moritz', 'Jan Kowalski', 'Li', 'Ed']) {
    assert.equal(checkName(name), undefined, name)
  }
})

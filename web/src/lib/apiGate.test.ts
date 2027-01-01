import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { collections } from '@/collections/index'
import { effectiveMethod, isForeignOrigin, judge, PUBLIC_FILES, type Verdict } from './apiGate'

const at = (address: string) => address.split('/')

function check(verdict: Verdict, calls: [method: string, address: string][]) {
  const wrong = calls
    .map(([method, address]) => ({ method, address, got: judge(method, at(address)) }))
    .filter(({ got }) => got !== verdict)
  assert.deepEqual(wrong, [])
}

test('without a login: exactly what the site and the login screen call', () => {
  check('public', [
    ['GET', 'users/me'],
    ['POST', 'users/login'],
    ['POST', 'users/logout'],
    ['POST', 'users/refresh-token'],
    ['POST', 'users/forgot-password'],
    ['POST', 'users/reset-password'],
    ['POST', 'users/first-register'],
    ['GET', 'customers/me'],
    ['POST', 'customers/logout'],
    ['POST', 'newsletter/unsubscribe'],
    ['GET', 'media/file/skaly.jpg'],
    ['GET', 'gallery-photos/file/zdjęcie z obozu (2).JPG'],
    ['GET', 'hero-wide-photos/file/a..b.webp'],
    ['GET', 'hero-tall-photos/file/12.jpg'],
  ])
})

test('everything else is for the school', () => {
  check('school', [
    ['GET', 'courses'],
    ['GET', 'sessions/12'],
    ['POST', 'messages'],
    ['GET', 'messages'],
    ['GET', 'camp-registrations/12'],
    ['GET', 'bookings/12/contract'],
    ['GET', 'sessions/12/export'],
    ['GET', 'globals/site-config'],
    ['POST', 'payload-preferences/collection-bookings-12'],
    ['GET', 'og'],
    ['GET', 'access'],
    ['POST', 'reorder'],
    ['OPTIONS', 'users/me'],
    ['GET', 'private-files/file/podpis.png'],
    // The same words with another method, spelling or length are not on the list.
    ['POST', 'users/me'],
    ['GET', 'users/login'],
    ['POST', 'users'],
    ['POST', 'users/LOGIN'],
    ['POST', 'Users/login'],
    ['POST', 'users/unlock'],
    ['POST', 'customers/login'],
    ['POST', 'customers/first-register'],
    ['POST', 'customers/verify/a1b2c3'],
    ['GET', 'newsletter/unsubscribe'],
    ['GET', 'users/me/12'],
    ['DELETE', 'media/file/skaly.jpg'],
    ['POST', 'media/file/skaly.jpg'],
    ['GET', 'media/12'],
  ])
})

test('an address Payload would read as another one opens nothing, for the school too', () => {
  check('unknown', [
    ['GET', 'camp-registrations/12.pdf'],
    ['GET', 'camp-registrations/12abc'],
    ['GET', 'camp-registrations/12 '],
    ['GET', 'camp-registrations/12;x.jpg'],
    ['GET', 'camp-registrations/1e3'],
    ['GET', 'camp-registrations/-1'],
    ['GET', 'bookings/12.0/contract'],
    ['GET', 'bookings/12/contract.pdf'],
    ['GET', 'users/me.json'],
    ['GET', 'customers/me%20'],
    ['GET', 'media/file/a/b.jpg'],
    ['GET', 'camp-registrations/'],
  ])
  // An encoded slash arrives decoded, inside one segment.
  assert.equal(judge('GET', ['camp-registrations', '12/../../media/file/x.jpg']), 'unknown')
  assert.equal(judge('GET', ['media', 'file', '../../x.jpg']), 'unknown')
  assert.equal(judge('GET', ['media', 'file', '..\\x.jpg']), 'unknown')
})

test('a POST that Payload will serve as a GET is judged as a GET', () => {
  const plain = new Headers()
  assert.equal(effectiveMethod('post', plain), 'POST')
  assert.equal(effectiveMethod('HEAD', plain), 'GET')
  for (const name of ['X-Payload-HTTP-Method-Override', 'X-HTTP-Method-Override']) {
    assert.equal(effectiveMethod('POST', new Headers({ [name]: 'GET' })), 'GET')
    // Payload ignores it on anything but a POST.
    assert.equal(effectiveMethod('DELETE', new Headers({ [name]: 'GET' })), 'DELETE')
  }
})

test('a request sent by another site’s page is recognised, one without an origin is not', () => {
  const foreign = (origin: string | null, host = 'abcwspinania.info') =>
    isForeignOrigin(new Headers({ host, ...(origin === null ? {} : { origin }) }))

  assert.equal(foreign('https://abcwspinania.info'), false)
  assert.equal(foreign('http://localhost:3000', 'localhost:3000'), false)
  assert.equal(foreign(null), false)
  for (const origin of [
    'https://poczta.abcwspinania.info',
    'https://abcwspinania.info.evil.example',
    'https://evil.example',
    'https://abcwspinania.info:8443',
    'null',
    '',
  ])
    assert.equal(foreign(origin), true, origin)
  assert.equal(isForeignOrigin(new Headers({ origin: 'https://abcwspinania.info' })), true)
})

test('the public file collections exist, take uploads, and are the ones images are loaded from', () => {
  const uploads = collections.filter((c) => c.upload).map((c) => c.slug)
  assert.deepEqual(
    PUBLIC_FILES.filter((slug) => !uploads.includes(slug)),
    [],
  )
  // Rule 23 in CLAUDE.md: `next/image` lists the same addresses.
  const nextConfig = readFileSync(path.resolve(import.meta.dirname, '../../next.config.ts'), 'utf8')
  const patterns = [...nextConfig.matchAll(/\/api\/([a-z-]+)\/file\/\*\*/g)].map((m) => m[1])
  assert.deepEqual([...new Set(patterns)].sort(), [...PUBLIC_FILES].sort())
})

test('nginx lets a whole photo through for every collection that takes files', () => {
  const conf = readFileSync(path.resolve(import.meta.dirname, '../../../deploy/nginx.conf'), 'utf8')
  const block =
    /location ~ \^\/api\/\(([a-z|-]+)\)\(\/\[0-9\]\+\)\?\$ \{\s+client_max_body_size 25m;/.exec(
      conf,
    )
  assert.ok(block, 'the block "Uploading files" in deploy/nginx.conf changed shape')
  const uploads = collections.filter((c) => c.upload).map((c) => c.slug)
  assert.deepEqual(block[1].split('|').sort(), uploads.sort())
})

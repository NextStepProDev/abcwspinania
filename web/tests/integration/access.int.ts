import assert from 'node:assert/strict'

import {
  BASE_URL,
  cleanup,
  email,
  http,
  makeAdmin,
  makeBooking,
  makeCourse,
  makeCustomer,
  makeSession,
  payload,
  removeWhere,
  tag,
  test,
} from './harness'

const ONE_PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

/**
 * Who reads what over the REST API — a promise to the client: a
 * participant must not read other people's data through `/api/*`. Two layers
 * (CLAUDE.md, rules 28 and 35): the gate in front of the whole API
 * (`lib/apiGate.ts`), asked here over HTTP, and the collections' own access
 * rules behind it, asked through the Local API, because over HTTP nobody but
 * the school gets that far any more.
 */

/** Said by the gate, never by Payload — tells which of the two refused. */
const GATE = /Brak dostępu\. Zaloguj się do panelu/

const COLLECTIONS = Object.keys(payload.collections)
const GLOBALS = payload.config.globals.map((g) => g.slug)

/** Every list, record and global, and the odd addresses that are not collections. */
const CLOSED: [method: string, path: string][] = [
  ...COLLECTIONS.map((slug): [string, string] => ['GET', `/api/${slug}?limit=1`]),
  ...GLOBALS.map((slug): [string, string] => ['GET', `/api/globals/${slug}`]),
  ['GET', '/api/sessions?sort=bookings.email&depth=10'],
  ['GET', '/api/access'],
  ['GET', '/api/og?title=x'],
  // Refused before Payload looks at the body: with `{}` it would answer 400.
  ['POST', '/api/messages'],
  ['POST', '/api/newsletter'],
  ['POST', `/api/payload-preferences/${tag}`],
  ['POST', '/api/courses'],
  ['PATCH', '/api/courses/1'],
  ['PUT', '/api/courses/1'],
  ['DELETE', '/api/courses/1'],
  ['OPTIONS', '/api/courses'],
  ['POST', '/api/users/unlock'],
  ['POST', '/api/customers/login'],
]

async function notRefusedByTheGate(calls: typeof CLOSED, token?: string) {
  const wrong: string[] = []
  for (const [method, path] of calls) {
    const body = method === 'GET' || method === 'OPTIONS' ? undefined : '{}'
    const response = await http(path, { method, token, body })
    const text = await response.text()
    if (response.status !== 403 || !GATE.test(text))
      wrong.push(`${method} ${path} — ${response.status} ${text.slice(0, 60)}`)
  }
  return wrong
}

test('anonymous: the whole API is closed, public content included', async () => {
  assert.ok(
    COLLECTIONS.includes('payload-preferences') && COLLECTIONS.includes('camp-registrations'),
  )
  assert.deepEqual(await notRefusedByTheGate(CLOSED), [])
})

test('participant: the same — a login on the site opens nothing in the API', async () => {
  const ola = await makeCustomer('ola-gate')
  assert.deepEqual(await notRefusedByTheGate(CLOSED, ola.token), [])
  const { totalDocs } = await payload.count({
    collection: 'payload-preferences',
    where: { key: { equals: tag } },
    overrideAccess: true,
  })
  assert.equal(totalDocs, 0)
})

test('a POST dressed up as a GET does not slip through', async () => {
  for (const name of ['X-Payload-HTTP-Method-Override', 'X-HTTP-Method-Override']) {
    for (const path of ['/api/courses', '/api/users/login', '/api/newsletter/unsubscribe']) {
      const response = await http(path, { method: 'POST', headers: { [name]: 'GET' } })
      assert.equal(response.status, 403, `${path} with ${name} answered ${response.status}`)
    }
  }
})

test('without a login: the site’s and the login screen’s own calls get through', async () => {
  const course = await makeCourse()
  for (const path of ['/api/users/me', '/api/customers/me']) {
    const response = await http(path)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('cache-control'), 'private, no-store', path)
    assert.equal((await response.json()).user, null, path)
  }
  // Empty bodies: Payload answers with its own refusal, and no email goes out.
  for (const path of [
    '/api/users/login',
    '/api/users/logout',
    '/api/users/refresh-token',
    '/api/users/forgot-password',
    '/api/users/reset-password',
    '/api/users/first-register',
    '/api/customers/logout',
    '/api/newsletter/unsubscribe',
  ]) {
    const text = await (await http(path, { method: 'POST', body: '{}' })).text()
    assert.doesNotMatch(text, GATE, path)
  }
  // Content is on the site itself; a photo under its own address, spaces and all.
  assert.equal((await http(`/kursy/${course.slug}`)).status, 200)
  const photo = await payload.create({
    collection: 'media',
    data: {},
    file: {
      data: ONE_PIXEL,
      mimetype: 'image/png',
      name: `${email('photo').split('@')[0]} zdjęcie.png`,
      size: ONE_PIXEL.length,
    },
    overrideAccess: true,
  })
  cleanup(() => payload.delete({ collection: 'media', id: photo.id, overrideAccess: true }))
  const file = await http(photo.url!)
  assert.equal(file.status, 200, photo.url!)
  assert.equal(file.headers.get('content-type'), 'image/png')
  // Its cache rule is nginx's; "no-store" here would undo it wherever there is no nginx.
  assert.doesNotMatch(file.headers.get('cache-control') ?? '', /no-store/)
})

test('participant: still recognised by the site’s header', async () => {
  const ola = await makeCustomer('ola-me')
  const { user } = await (await http('/api/customers/me', { token: ola.token })).json()
  assert.equal(user.email, ola.email)
})

test('school: logs in and works — lists, records, globals, preferences, files', async () => {
  const admin = await makeAdmin()
  const login = await http('/api/users/login', {
    method: 'POST',
    body: JSON.stringify({ email: admin.email, password: 'integration-test-password' }),
  })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie')!.split(';')[0]
  const course = await makeCourse()
  const session = await makeSession(course.id)
  const booking = await makeBooking(session.id, 'gate-school')

  // Payload's own bookkeeping, not served over REST to anyone.
  const internal = ['payload-kv', 'payload-migrations']
  const wrong: string[] = []
  for (const path of [
    ...COLLECTIONS.filter((slug) => !internal.includes(slug)).map((slug) => `/api/${slug}?limit=1`),
    ...GLOBALS.map((slug) => `/api/globals/${slug}`),
    `/api/courses/${course.id}`,
    `/api/courses/versions?limit=1`,
    `/api/bookings/${booking.id}`,
    `/api/sessions/${session.id}/export`,
    '/api/access',
  ]) {
    const response = await http(path, { headers: { Cookie: cookie } })
    if (response.status !== 200) wrong.push(`${path} — ${response.status}`)
    else if (!/no-store/.test(response.headers.get('cache-control') ?? ''))
      wrong.push(`${path} — may be cached`)
  }
  assert.deepEqual(wrong, [])

  // The panel asks for long lists of related records this way (`Relationship`).
  const longQuery = await http('/api/courses', {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'X-Payload-HTTP-Method-Override': 'GET',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: `where[id][equals]=${course.id}`,
  })
  assert.equal(longQuery.status, 200)
  assert.equal((await longQuery.json()).docs[0].id, course.id)

  // The key Payload uses for a list's columns; the panel saves it on every change.
  const key = `collection-courses-${course.id}`
  const saved = await http(`/api/payload-preferences/${key}`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: JSON.stringify({ value: { limit: 25 } }),
  })
  assert.equal(saved.status, 200)
  cleanup(() => removeWhere('payload-preferences', { key: { equals: key } }))
  const changed = await http(`/api/courses/${course.id}`, {
    method: 'PATCH',
    headers: { Cookie: cookie },
    body: JSON.stringify({ title: `${course.title} — zmiana` }),
  })
  assert.equal(changed.status, 200)

  // The same login, sent by a page: ours may save, another site's may not —
  // a subdomain of ours included, which `SameSite=Lax` lets through.
  const from = (origin: string) =>
    http(`/api/courses/${course.id}`, {
      method: 'PATCH',
      headers: { Cookie: cookie, Origin: origin },
      body: JSON.stringify({ title: `${course.title} — ${origin}` }),
    })
  for (const origin of ['https://poczta.abcwspinania.info', 'https://evil.example', 'null'])
    assert.equal((await from(origin)).status, 403, origin)
  const untouched = await payload.findByID({ collection: 'courses', id: course.id })
  assert.equal(untouched.title, `${course.title} — zmiana`)
  assert.equal((await from(new URL(BASE_URL).origin)).status, 200)
})

test('school: an address with something after the record’s number opens nothing', async () => {
  const admin = await makeAdmin()
  const session = await makeSession((await makeCourse()).id)
  const { id } = await makeBooking(session.id, 'gate-suffix')
  for (const tail of [
    '.pdf',
    'abc',
    '%20.jpg',
    '%3Bx.css',
    '%2f..%2f..%2fmedia%2ffile%2fx.jpg',
    '.0/contract',
  ]) {
    const response = await http(`/api/bookings/${id}${tail}`, { token: admin.token })
    const text = await response.text()
    assert.equal(response.status, 404, `${tail} answered ${response.status}`)
    assert.ok(!text.includes(email('gate-suffix')), tail)
  }
})

// --- the second layer: the collections' own access rules ---------------------------

/** The same rules REST would apply, asked as this participant. */
const as = (customer: { id: number }) => ({
  overrideAccess: false as const,
  user: { ...customer, collection: 'customers' } as never,
})

test('access rules: a participant sees own bookings only, never another participant’s', async () => {
  const course = await makeCourse()
  const session = await makeSession(course.id)
  const ola = await makeCustomer('ola')
  const jan = await makeCustomer('jan')
  const own = await makeBooking(session.id, 'ola', { customer: ola.id, email: ola.email })
  const other = await makeBooking(session.id, 'jan', { customer: jan.id, email: jan.email })

  const list = await payload.find({ collection: 'bookings', limit: 100, depth: 0, ...as(ola) })
  const ids = list.docs.map((d) => d.id)
  assert.ok(ids.includes(own.id), 'own booking missing')
  assert.ok(!ids.includes(other.id), 'another participant’s booking visible')
  await assert.rejects(payload.findByID({ collection: 'bookings', id: other.id, ...as(ola) }))

  // The school's notes never reach the participant, even on their own booking.
  const mine = await payload.findByID({ collection: 'bookings', id: own.id, depth: 0, ...as(ola) })
  assert.equal('adminNotes' in mine, false)
  assert.equal('emailIssue' in mine, false)
  assert.ok(
    !JSON.stringify(
      await payload.findByID({ collection: 'sessions', id: session.id, ...as(ola) }),
    ).includes(jan.email),
    'another participant’s email in the session',
  )
})

test('access rules: a participant reads no school data and writes no content', async () => {
  const ola = await makeCustomer('ola3')
  for (const collection of [
    'messages',
    'newsletter',
    'users',
    'broadcasts',
    'broadcast-deliveries',
    'camp-registrations',
    'private-files',
  ] as const) {
    await assert.rejects(payload.find({ collection, limit: 1, ...as(ola) }), collection)
  }
  await assert.rejects(
    payload.create({
      collection: 'courses',
      data: { title: 'x', slug: email('x') } as never,
      ...as(ola),
    }),
  )
  const others = await payload.find({ collection: 'customers', limit: 100, ...as(ola) })
  assert.deepEqual(
    others.docs.map((d) => d.id),
    [ola.id],
  )
})

test('school: the dashboard tile links open the filtered list', async () => {
  const admin = await makeAdmin()
  const page = await (
    await http('/admin', { headers: { Cookie: `payload-token=${admin.token}` } })
  ).text()
  assert.match(page, /Maile, które nie doszły/)
  // Filters with several conditions are encoded by index, not as "[object Object]",
  // one field each (`adminListUrl.ts`) so the "Filtry" panel shows them all — and
  // not as `where[or]…`, on which Payload opens that panel every time.
  assert.match(page, /where%5Band%5D%5B0%5D%5BemailIssueAt%5D%5Bexists%5D=true/)
  assert.doesNotMatch(page, /where%5Bor%5D/)
  assert.doesNotMatch(page, /object%20Object|\[object Object\]/)
})

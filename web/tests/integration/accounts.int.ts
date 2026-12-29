import assert from 'node:assert/strict'
import crypto from 'node:crypto'

import { requestPasswordReset, resendVerification } from '@/app/(frontend)/konto/actions'
import { deleteStaleUnverifiedAccounts } from '@/lib/accountCleanup'

import {
  cleanup,
  email,
  http,
  makeAdmin,
  makeBooking,
  makeCourse,
  makeCustomer,
  makeSession,
  outbox,
  payload,
  removeWhere,
  richText,
  test,
} from './harness'
import { confirmWithPassword } from '@/lib/accountConfirm'
import { newToken } from '@/lib/newsletter'
import { saveAccountDetails } from '@/lib/accountDetails'

/**
 * Participant accounts over HTTP — what a person sees on the pages the
 * account emails link to.
 */

const PASSWORD = 'integration-test-password'

async function unconfirmedAccount(name: string, sentAt: Date) {
  const customer = await payload.create({
    collection: 'customers',
    data: {
      email: email(name),
      password: PASSWORD,
      firstName: name,
      lastName: 'Test',
      phone: '+48600100200',
      language: 'pl',
      consentText: 'test',
      consentDate: new Date().toISOString(),
      _verified: false,
    } as never,
    overrideAccess: true,
    disableVerificationEmail: true,
  })
  cleanup(() => removeWhere('customers', { id: { equals: customer.id } }))
  // The same write path the site uses (`sendVerificationLink`).
  const token = crypto.randomBytes(20).toString('hex')
  await payload.db.updateOne({
    collection: 'customers',
    id: customer.id,
    data: { _verificationToken: token, verificationSentAt: sentAt.toISOString() },
  })
  return { id: customer.id, token, address: customer.email }
}

test('opening the confirmation link confirms nothing; the link with the password does', async () => {
  const { id, token, address } = await unconfirmedAccount('confirm', new Date())
  const course = await makeCourse()
  const session = await makeSession(course.id)
  const booking = await makeBooking(session.id, 'confirm', { email: address })
  const verified = async () =>
    (await payload.findByID({ collection: 'customers', id, overrideAccess: true }))._verified
  const owner = async () =>
    (
      await payload.findByID({
        collection: 'bookings',
        id: booking.id,
        depth: 0,
        overrideAccess: true,
      })
    ).customer

  // A mail scanner, or the owner of the address clicking out of habit while a
  // stranger registered it: no account may come alive from that (22.12.2026).
  const page = await (await http(`/konto/potwierdz?token=${token}`)).text()
  assert.match(page, /Potwierdź adres/)
  assert.equal(await verified(), false, 'opening the link confirmed the account')
  assert.equal(await owner(), null, 'opening the link attached a booking')

  assert.deepEqual(await confirmWithPassword(payload, token, 'not-the-password'), {
    kind: 'wrongPassword',
  })
  assert.equal(await verified(), false, 'a wrong password confirmed the account')
  assert.equal(await owner(), null)

  const result = await confirmWithPassword(payload, token, PASSWORD)
  assert.equal(result.kind, 'loggedIn')
  assert.equal(await verified(), true)
  assert.equal(await owner(), id, 'the booking made without an account joins it')

  // Reported 10.10.2026: opened again, the link must not say it is broken.
  const again = await (await http(`/konto/potwierdz?token=${token}`)).text()
  assert.match(again, /Adres potwierdzony/, 'second opening')
  assert.equal((await confirmWithPassword(payload, token, PASSWORD)).kind, 'loggedIn')
  assert.equal((await confirmWithPassword(payload, token, 'wrong')).kind, 'wrongPassword')
})

test('confirming: guesses lock the account, an unknown token opens nothing', async () => {
  const { id, token } = await unconfirmedAccount('confirm-guess', new Date())
  for (let i = 0; i < 5; i++) await confirmWithPassword(payload, token, `guess-${i}`)
  assert.equal((await confirmWithPassword(payload, token, PASSWORD)).kind, 'wrongPassword')
  const account = await payload.findByID({ collection: 'customers', id, overrideAccess: true })
  assert.equal(account._verified, false)
  for (const unknown of ['', 'f'.repeat(40)])
    assert.equal((await confirmWithPassword(payload, unknown, PASSWORD)).kind, 'invalid')
})

test('an expired confirmation link confirms nothing', async () => {
  const { id, token } = await unconfirmedAccount(
    'confirm-late',
    new Date(Date.now() - 3 * 86_400_000),
  )
  const page = await (await http(`/konto/potwierdz?token=${token}`)).text()
  assert.match(page, /Ten link wygasł/)
  assert.equal((await confirmWithPassword(payload, token, PASSWORD)).kind, 'expired')
  const account = await payload.findByID({ collection: 'customers', id, overrideAccess: true })
  assert.equal(account._verified, false)
})

test('"Wyślij link ponownie" on a confirmed address sends the "already confirmed" email', async () => {
  // Reported 10.10.2026: it sent nothing, while the page said a link was sent.
  const customer = await makeCustomer('resend-confirmed')
  const form = new FormData()
  form.set('email', customer.email)
  const answer = await resendVerification({ status: 'idle' }, form)
  assert.equal(answer.status, 'done')
  const mail = outbox.filter((m) => m.to === customer.email)
  assert.equal(mail.length, 1)
  assert.match(mail[0].subject, /Masz już konto/)
  assert.match(mail[0].text, /już potwierdzony/)
})

test('the school erases everything about one person, only after typing the address again', async () => {
  const admin = await makeAdmin()
  const person = await makeCustomer('erase-me')
  const other = await makeCustomer('erase-me-not')
  const course = await makeCourse()
  const session = await makeSession(course.id)
  const own = await makeBooking(session.id, 'erase-me', { customer: person.id })
  const loose = await makeBooking(session.id, 'erase-me') // made without logging in
  const kept = await makeBooking(session.id, 'erase-me-not', { customer: other.id })
  // Contains the address but is not it — `like` finds it, the exact check must not.
  const lookalike = await makeBooking(session.id, 'erase-me-lookalike', {
    email: `a${person.email}`,
  })
  const message = await payload.create({
    collection: 'messages',
    data: {
      name: 'Erase Me',
      email: person.email.toUpperCase(), // typed by hand, in capitals
      message: 'Pytanie',
      consentText: 'test',
      consentDate: new Date().toISOString(),
    } as never,
    overrideAccess: true,
  })
  cleanup(() => removeWhere('messages', { id: { equals: message.id } }))
  const subscription = await payload.create({
    collection: 'newsletter',
    data: {
      email: person.email,
      status: 'subscribed',
      token: newToken(),
      language: 'pl',
      consentText: 'test',
      consentDate: new Date().toISOString(),
    },
    overrideAccess: true,
  })
  cleanup(() => removeWhere('newsletter', { id: { equals: subscription.id } }))
  // The table the panel does not show: who a sent broadcast went to.
  const broadcast = await payload.create({
    collection: 'broadcasts',
    data: { subject: 'Test', content: richText('Treść.'), audience: 'newsletter' } as never,
    overrideAccess: true,
  })
  cleanup(() =>
    payload.delete({ collection: 'broadcasts', id: broadcast.id, overrideAccess: true }),
  )
  const [delivery, otherDelivery] = await Promise.all(
    [person.email, other.email].map((address) =>
      payload.create({
        collection: 'broadcast-deliveries',
        data: { broadcast: broadcast.id, email: address, language: 'pl' } as never,
        overrideAccess: true,
      }),
    ),
  )

  const summary = await (
    await http(`/api/customers/erase?email=${encodeURIComponent(person.email)}`, {
      token: admin.token,
    })
  ).json()
  assert.equal(summary.account?.email, person.email)
  assert.equal(summary.bookings, 2)
  assert.equal(summary.messages, 1)
  assert.equal(summary.newsletter, 1)
  assert.equal(summary.deliveries, 1)

  // A participant may not ask, and a wrong confirmation erases nothing.
  const asParticipant = await http('/api/customers/erase', {
    method: 'POST',
    token: other.token,
    body: JSON.stringify({ email: person.email, confirm: person.email }),
  })
  assert.equal(asParticipant.status, 403)
  const mistyped = await http('/api/customers/erase', {
    method: 'POST',
    token: admin.token,
    body: JSON.stringify({ email: person.email, confirm: 'someone@else.pl' }),
  })
  assert.equal(mistyped.status, 400)
  assert.equal(
    (
      await payload.count({
        collection: 'bookings',
        where: { id: { in: [own.id, loose.id] } },
        overrideAccess: true,
      })
    ).totalDocs,
    2,
  )

  const erased = await http('/api/customers/erase', {
    method: 'POST',
    token: admin.token,
    body: JSON.stringify({ email: person.email, confirm: ` ${person.email.toUpperCase()} ` }),
  })
  assert.equal(erased.status, 200)

  const count = async (
    collection: 'customers' | 'bookings' | 'messages' | 'newsletter' | 'broadcast-deliveries',
    ids: number[],
  ) =>
    (await payload.count({ collection, where: { id: { in: ids } }, overrideAccess: true }))
      .totalDocs
  assert.equal(await count('customers', [person.id]), 0)
  assert.equal(await count('bookings', [own.id, loose.id]), 0)
  assert.equal(await count('messages', [message.id]), 0)
  assert.equal(await count('newsletter', [subscription.id]), 0)
  assert.equal(await count('broadcast-deliveries', [delivery.id]), 0)
  assert.equal(await count('broadcast-deliveries', [otherDelivery.id]), 1)
  // Somebody else's account and bookings — also one whose address contains
  // this one — are untouched.
  assert.equal(await count('customers', [other.id]), 1)
  assert.equal(await count('bookings', [kept.id, lookalike.id]), 2)
})

test('the school downloads a copy of one person’s data — no secrets in it', async () => {
  const admin = await makeAdmin()
  const person = await makeCustomer('copy-me')
  const course = await makeCourse()
  const session = await makeSession(course.id)
  await makeBooking(session.id, 'copy-me', { customer: person.id, notes: 'Bez glutenu' })
  const subscription = await payload.create({
    collection: 'newsletter',
    data: {
      email: person.email,
      status: 'subscribed',
      token: newToken(),
      language: 'pl',
      consentText: 'zgoda na newsletter',
      consentDate: new Date().toISOString(),
    },
    overrideAccess: true,
  })
  cleanup(() => removeWhere('newsletter', { id: { equals: subscription.id } }))

  const asParticipant = await http(
    `/api/customers/person-data?email=${encodeURIComponent(person.email)}`,
    { token: person.token },
  )
  assert.equal(asParticipant.status, 403)

  // By default the readable document the person gets back (12.10.2026).
  const page = await http(
    `/api/customers/person-data?email=${encodeURIComponent(person.email.toUpperCase())}`,
    { token: admin.token },
  )
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  assert.match(page.headers.get('content-disposition') ?? '', /attachment;.*\.html"/)
  const document = await page.text()
  assert.match(document, /Twoje dane w ABC Wspinania/)
  assert.match(document, /Bez glutenu/)
  assert.doesNotMatch(document, new RegExp(subscription.token as string))

  // `format=json` — the same data for moving it to another company.
  const response = await http(
    `/api/customers/person-data?email=${encodeURIComponent(person.email.toUpperCase())}&format=json`,
    { token: admin.token },
  )
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-disposition') ?? '', /attachment;.*\.json"/)
  const text = await response.text()
  const copy = JSON.parse(text)
  assert.equal(copy.account.email, person.email)
  assert.equal(copy.bookings.length, 1)
  assert.equal(copy.bookings[0].notes, 'Bez glutenu')
  assert.ok(copy.bookings[0].session, 'which course and date')
  assert.equal(copy.newsletter.length, 1)
  // Passwords, tokens and sessions are not the person's data — they are keys.
  assert.doesNotMatch(text, /"(hash|salt|token|_verificationToken|resetPasswordToken|sessions)"/)
  assert.doesNotMatch(text, new RegExp(subscription.token as string))
})

test('"Twoje dane": the account and its upcoming bookings change; cancelled and past ones stay', async () => {
  const customer = await makeCustomer('details')
  const course = await makeCourse()
  const ahead = await makeSession(course.id)
  const later = await makeSession(course.id)
  const past = await makeSession(course.id, { daysAhead: -40 })
  const mine = { customer: customer.id, email: customer.email }
  const upcoming = await makeBooking(ahead.id, 'details', mine)
  const cancelled = await makeBooking(later.id, 'details', { ...mine, status: 'cancelled' })
  const old = await makeBooking(past.id, 'details', mine)
  const spotsBefore = (
    await payload.findByID({
      collection: 'sessions',
      id: ahead.id,
      joins: false,
      overrideAccess: true,
    })
  ).spotsLeft
  outbox.length = 0

  const details = { firstName: 'Aleksandra', lastName: 'Nowak-Kowalska', phone: '+48700200300' }
  assert.equal(await saveAccountDetails(payload, customer.id, details), 1)

  const account = await payload.findByID({
    collection: 'customers',
    id: customer.id,
    overrideAccess: true,
  })
  assert.deepEqual(
    { firstName: account.firstName, lastName: account.lastName, phone: account.phone },
    details,
  )
  const read = (id: number) =>
    payload.findByID({ collection: 'bookings', id, depth: 0, overrideAccess: true })
  const now = await read(upcoming.id)
  assert.deepEqual({ firstName: now.firstName, lastName: now.lastName, phone: now.phone }, details)
  assert.match(now.label ?? '', /^Aleksandra Nowak-Kowalska/, 'the panel label follows the name')
  assert.equal(now.status, upcoming.status, 'the status is untouched')
  for (const kept of [cancelled, old]) {
    const doc = await read(kept.id)
    assert.equal(doc.firstName, 'details')
    assert.equal(doc.phone, '+48600100200')
  }
  const spotsAfter = (
    await payload.findByID({
      collection: 'sessions',
      id: ahead.id,
      joins: false,
      overrideAccess: true,
    })
  ).spotsLeft
  assert.equal(spotsAfter, spotsBefore)
  assert.equal(outbox.length, 0, 'nobody is emailed')
})

const formOf = (fields: Record<string, string>) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return form
}
const mailsTo = (address: string) => outbox.filter((m) => m.to === address).length

test('account emails: a second request within a minute sends nothing and says the same', async () => {
  const late = await unconfirmedAccount('pause-verify', new Date(Date.now() - 120_000))
  const first = await resendVerification({ status: 'idle' }, formOf({ email: late.address }))
  const second = await resendVerification({ status: 'idle' }, formOf({ email: late.address }))
  assert.equal(mailsTo(late.address), 1, 'the confirmation link went out twice')
  assert.deepEqual(second, first, 'the answer tells the two apart')

  const reset = await makeCustomer('pause-reset')
  await requestPasswordReset({ status: 'idle' }, formOf({ email: reset.email }))
  const token = async () =>
    (
      (await payload.db.findOne({
        collection: 'customers',
        where: { email: { equals: reset.email } },
      })) as { resetPasswordToken?: string } | null
    )?.resetPasswordToken
  const issued = await token()
  await requestPasswordReset({ status: 'idle' }, formOf({ email: reset.email }))
  assert.equal(mailsTo(reset.email), 1, 'the reset link went out twice')
  assert.ok(issued)
  assert.equal(await token(), issued, 'the link already sent stopped working')
})

test('the emailed reset link holds the minimum password length: 12 in the panel, 10 for a participant', async () => {
  const admin = await makeAdmin()
  const customer = await makeCustomer('reset-short')
  for (const [collection, address, min] of [
    ['users', admin.email, 12],
    ['customers', customer.email, 10],
  ] as const) {
    const reset = async (password: string) => {
      const token = await payload.forgotPassword({
        collection,
        data: { email: address },
        disableEmail: true,
      })
      return payload.resetPassword({
        collection,
        data: { token: token!, password },
        overrideAccess: true,
      })
    }
    await assert.rejects(reset('x'.repeat(min - 1)), /password/, `${collection}: too short passed`)
    assert.ok((await reset('x'.repeat(min))).user, `${collection}: long enough refused`)
  }
})

test('a participant’s new address: unconfirmed, logged out, the old links dead, bookings moved', async () => {
  const customer = await makeCustomer('moving')
  const course = await makeCourse()
  const session = await makeSession(course.id)
  const booking = await makeBooking(session.id, 'moving', { customer: customer.id })
  const reset = await payload.forgotPassword({
    collection: 'customers',
    data: { email: customer.email },
    disableEmail: true,
  })
  const address = email('moved')
  // Booked by a stranger or by the person, without an account: not theirs yet.
  const other = await makeBooking(session.id, 'moved')
  outbox.length = 0
  const answer = await payload.update({
    collection: 'customers',
    id: customer.id,
    data: { email: address, _verified: true },
    overrideAccess: true,
  })
  // The panel compares this date on the next edit; an older one reads as
  // somebody else's change and blocks the page.
  const kept = await payload.findByID({
    collection: 'customers',
    id: customer.id,
    overrideAccess: true,
  })
  assert.equal(answer.updatedAt, kept.updatedAt)
  const row = (await payload.db.findOne({
    collection: 'customers',
    where: { id: { equals: customer.id } },
  })) as { _verified?: boolean; sessions?: unknown[]; _verificationToken?: string }
  assert.equal(row._verified, false)
  assert.equal(row.sessions?.length ?? 0, 0)
  assert.ok(row._verificationToken)
  await assert.rejects(
    payload.resetPassword({
      collection: 'customers',
      data: { token: reset!, password: 'x'.repeat(12) },
      overrideAccess: true,
    }),
    'the link sent to the old address still sets a password',
  )
  assert.deepEqual(
    outbox.map((m) => m.to),
    [address],
  )
  assert.match(outbox[0].text, new RegExp(row._verificationToken!))
  assert.match(outbox[0].subject, /nowy adres/)
  const read = (id: number) =>
    payload.findByID({ collection: 'bookings', id, depth: 0, overrideAccess: true })
  const moved = await read(booking.id)
  assert.equal(moved.email, address)
  assert.equal(moved.customer, customer.id)
  assert.equal((await read(other.id)).customer ?? null, null)

  // Unconfirmed a month later: a sign-up nobody finished is deleted, this
  // account stays — also after its address was changed again meanwhile.
  for (const to of [email('moved-again'), address])
    await payload.update({
      collection: 'customers',
      id: customer.id,
      data: { email: to },
      overrideAccess: true,
    })
  const longAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const abandoned = await unconfirmedAccount('abandoned', longAgo)
  for (const id of [customer.id, abandoned.id])
    await payload.db.updateOne({
      collection: 'customers',
      id,
      data: { createdAt: longAgo.toISOString(), verificationSentAt: longAgo.toISOString() },
    })
  await deleteStaleUnverifiedAccounts()
  const { docs: left } = await payload.find({
    collection: 'customers',
    where: { id: { in: [customer.id, abandoned.id] } },
    limit: 5,
    overrideAccess: true,
  })
  assert.deepEqual(
    left.map((c) => c.id),
    [customer.id],
  )

  // Anything else changed leaves the account as it was.
  await payload.db.updateOne({
    collection: 'customers',
    id: customer.id,
    data: { _verified: true },
  })
  const same = await payload.update({
    collection: 'customers',
    id: customer.id,
    data: { language: 'en' },
    overrideAccess: true,
  })
  assert.equal(same._verified, true)
})

test('a panel reset link dies with a change of the address or the password', async () => {
  for (const [name, data] of [
    ['address', { email: email('admin-moved') }],
    ['password', { password: 'another-long-password' }],
  ] as const) {
    const admin = await makeAdmin()
    const token = await payload.forgotPassword({
      collection: 'users',
      data: { email: admin.email },
      disableEmail: true,
    })
    await payload.update({ collection: 'users', id: admin.id, data, overrideAccess: true })
    await assert.rejects(
      payload.resetPassword({
        collection: 'users',
        data: { token: token!, password: 'x'.repeat(12) },
        overrideAccess: true,
      }),
      `the link outlived a new ${name}`,
    )
  }
})

test('a new panel account is announced to the others', async () => {
  const admin = await makeAdmin()
  outbox.length = 0
  const address = email('newpanel')
  const user = await payload.findByID({ collection: 'users', id: admin.id, overrideAccess: true })
  const created = await payload.create({
    collection: 'users',
    data: { email: address, password: 'integration-test-password' },
    user: { ...user, collection: 'users' },
    overrideAccess: true,
  })
  cleanup(() => payload.delete({ collection: 'users', id: created.id, overrideAccess: true }))
  const mail = outbox.find((m) => m.to === admin.email)
  assert.match(mail?.text ?? '', new RegExp(address))
  assert.ok(!outbox.some((m) => m.to === address))
})

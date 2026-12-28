import assert from 'node:assert/strict'

import type { PayloadRequest } from 'payload'

import { sendPasswordLink } from '@/lib/accountEmails'
import {
  forgetBookingLimits,
  holdPlacesFor,
  PLACES_PER_DAY,
  reportBookingSurge,
  SURGE,
} from '@/lib/bookingLimits'
import { createCampBookings } from '@/lib/bookingService'
import { processBroadcasts, summaryHandler } from '@/lib/broadcastSender'
import { sendCampAccountEmails } from '@/lib/campAccountEmails'
import { findByToken, saveRegistration, sendRegistrationEmails } from '@/lib/campRegistration'
import { countMail, forgetSentMail, MAIL_CEILINGS, NEWSLETTER_DAILY } from '@/lib/mailBudget'
import type { BudgetKind } from '@/lib/mailBudget'
import { confirmSubscription, subscribe } from '@/lib/newsletter'

import {
  cleanup,
  email,
  makeAdmin,
  makeBooking,
  makeCamp,
  makeCourse,
  makeCustomer,
  makeSession,
  outbox,
  payload,
  richText,
  tag,
  test,
  within,
} from './harness'

/**
 * The ceilings against floods (`lib/mailBudget.ts`, `lib/bookingLimits.ts`):
 * what still happens once one is reached — and what must go on regardless.
 */

const SCHOOL = 'school@example.invalid'

function useUp(kind: BudgetKind) {
  for (let i = 0; i < MAIL_CEILINGS[kind]; i++) countMail(kind)
}

/** The school's address set for one test; the day's emails forgotten before and after. */
async function withSchool(fn: () => Promise<void>) {
  const before = process.env.ADMIN_NOTIFY_EMAIL
  process.env.ADMIN_NOTIFY_EMAIL = SCHOOL
  forgetSentMail()
  outbox.length = 0
  try {
    await fn()
  } finally {
    forgetSentMail()
    if (before === undefined) delete process.env.ADMIN_NOTIFY_EMAIL
    else process.env.ADMIN_NOTIFY_EMAIL = before
  }
}

function writeMessage(name: string) {
  return payload
    .create({
      collection: 'messages',
      data: {
        name,
        email: email(name),
        message: 'Treść',
        status: 'new',
        consentText: 'test',
        consentDate: new Date().toISOString(),
      },
      overrideAccess: true,
    })
    .then((message) => {
      cleanup(() =>
        payload.delete({ collection: 'messages', id: message.id, overrideAccess: true }),
      )
      return message
    })
}

test('contact form: past the ceiling the message is kept, only the email stops', async () => {
  await withSchool(async () => {
    await writeMessage('msg-before')
    assert.equal(outbox.filter((m) => m.to === SCHOOL).length, 1)
    useUp('contact')
    const kept = await writeMessage('msg-after')
    assert.ok(kept.id)
    assert.equal(outbox.filter((m) => m.to === SCHOOL).length, 1)
  })
})

test('contact form: twelve messages at once do not wait for each other’s connection', async () => {
  // The count of emails runs inside the save (CLAUDE.md, rule 33).
  await withSchool(async () => {
    await within(
      20_000,
      'twelve messages at once',
      Promise.all(Array.from({ length: 12 }, (_, i) => writeMessage(`msg-many-${i}`))),
    )
    assert.equal(outbox.filter((m) => m.to === SCHOOL).length, 12)
  })
})

test('password links stop at the ceiling; an account made with a booking says so there', async () => {
  await withSchool(async () => {
    const ola = await makeCustomer('limit-ola')
    useUp('password')
    await sendPasswordLink(payload, ola.email)
    assert.equal(outbox.length, 0)

    useUp('account')
    const session = await makeSession((await makeCourse()).id)
    const booking = await makeBooking(session.id, 'limit-booking')
    await sendCampAccountEmails(payload, booking.id, 'pl', ola as never, null)
    assert.equal(outbox.length, 0)
    const noted = await payload.findByID({
      collection: 'bookings',
      id: booking.id,
      depth: 0,
      overrideAccess: true,
    })
    assert.match(noted.emailIssue ?? '', /nowe konto.*Nie pamiętam hasła/)
  })
})

test('newsletter form: past the ceiling everyone hears the same, on the list or not', async () => {
  await withSchool(async () => {
    const member = email('nl-member')
    await subscribe(payload, member, 'pl')
    const { docs } = await payload.find({
      collection: 'newsletter',
      where: { email: { equals: member } },
      overrideAccess: true,
    })
    await confirmSubscription(payload, docs[0]!.token!)
    assert.equal(await subscribe(payload, member, 'pl'), 'done')

    useUp('newsletter')
    const stranger = email('nl-stranger')
    assert.equal(await subscribe(payload, member, 'pl'), 'full')
    assert.equal(await subscribe(payload, stranger, 'pl'), 'full')
    const { totalDocs } = await payload.count({
      collection: 'newsletter',
      where: { email: { equals: stranger } },
      overrideAccess: true,
    })
    assert.equal(totalDocs, 0, 'a sign-up nobody can confirm was stored')
  })
})

test('panel "Nie pamiętam hasła": past the ceiling refused, the same for any address', async () => {
  await withSchool(async () => {
    const admin = await makeAdmin()
    const ask = (address: string) =>
      payload.forgotPassword({ collection: 'users', data: { email: address } })
    assert.ok(await ask(admin.email), 'the first one goes through')
    // The email just sent was counted: one less than the ceiling is enough.
    for (let i = 0; i < MAIL_CEILINGS.panel - 1; i++) countMail('panel')
    await assert.rejects(ask(admin.email), /Za dużo próśb/)
    await assert.rejects(ask(email('nobody')), /Za dużo próśb/)
  })
})

test('registration form: corrections email the school five times, then only save', async () => {
  const mailbox = process.env.CAMP_EMAIL
  process.env.CAMP_EMAIL = SCHOOL
  try {
    await withSchool(async () => {
      const camp = await makeCamp()
      const session = await makeSession(camp.id, { camp: true })
      const result = await createCampBookings(payload, {
        sessionId: session.id,
        campId: camp.id,
        contact: {
          firstName: 'Ola',
          lastName: 'Test',
          email: email('corr'),
          phone: '+48600100200',
        },
        children: [{ firstName: 'Zosia', lastName: 'Test' }],
        notes: null,
        language: 'pl',
        customerId: null,
        wantsAccount: false,
      })
      assert.ok(result.kind === 'done')
      const token = result.children[0]!.registrationToken!
      const send = async (medications: string) => {
        const ctx = (await findByToken(payload, token))!
        const saved = await saveRegistration(payload, ctx, {
          address: { street: 'ul. Testowa 1', postcode: '42-421', city: 'Rzędkowice' },
          invoiceRequested: false,
          invoiceCompany: null,
          children: {
            [result.children[0]!.booking.id]: {
              pesel: '15230701232',
              heightCm: 142,
              allergies: '',
              medications,
              diet: '',
              conditions: '',
              photoConsent: true,
            },
          },
        })
        await sendRegistrationEmails(payload, ctx, saved)
      }
      const toSchool = () => outbox.filter((m) => m.to === SCHOOL).length
      await send('pierwszy raz')
      assert.equal(toSchool(), 1)
      for (let i = 1; i <= 8; i++) await send(`poprawka ${i}`)
      assert.equal(toSchool(), 1 + 5)
      const { docs } = await payload.find({
        collection: 'camp-registrations',
        where: { booking: { equals: result.children[0]!.booking.id } },
        overrideAccess: true,
      })
      assert.equal(docs[0]!.medications, 'poprawka 8', 'the last correction was not saved')
    })
  } finally {
    if (mailbox === undefined) delete process.env.CAMP_EMAIL
    else process.env.CAMP_EMAIL = mailbox
  }
})

test('newsletter broadcast waits for tomorrow past its daily part; one to participants goes', async () => {
  const admin = await makeAdmin()
  const reader = email('nl-reader')
  await subscribe(payload, reader, 'pl')
  const { docs } = await payload.find({
    collection: 'newsletter',
    where: { email: { equals: reader } },
    overrideAccess: true,
  })
  await confirmSubscription(payload, docs[0]!.token!)
  const session = await makeSession((await makeCourse()).id)
  await makeBooking(session.id, 'nl-participant')

  const sending = async (data: Record<string, unknown>, to: string, newsletter?: number) => {
    const broadcast = await payload.create({
      collection: 'broadcasts',
      data: {
        subject: `Limit ${tag}`,
        content: richText('Treść.'),
        status: 'sending',
        startedAt: new Date().toISOString(),
        recipientsCount: 1,
        ...data,
      } as never,
      context: { broadcastQueue: true },
      overrideAccess: true,
    })
    cleanup(async () => {
      await payload.update({
        collection: 'broadcasts',
        id: broadcast.id,
        data: { status: 'sent' },
        context: { broadcastQueue: true },
        overrideAccess: true,
      })
      await payload.delete({ collection: 'broadcasts', id: broadcast.id, overrideAccess: true })
    })
    await payload.create({
      collection: 'broadcast-deliveries',
      data: { broadcast: broadcast.id, email: to, language: 'pl', newsletter, status: 'pending' },
      overrideAccess: true,
    })
    return broadcast.id
  }

  // The day's newsletter emails, already sent by an earlier one.
  const earlier = await sending({ audience: 'newsletter' }, email('nl-earlier'))
  await payload.update({
    collection: 'broadcasts',
    id: earlier,
    data: { status: 'sent' },
    context: { broadcastQueue: true },
    overrideAccess: true,
  })
  const sentAt = new Date(Date.now() - 3_600_000)
  await Promise.all(
    Array.from({ length: NEWSLETTER_DAILY }, (_, i) =>
      payload.db.create({
        collection: 'broadcast-deliveries',
        data: {
          broadcast: earlier,
          email: email(`nl-sent-${i}`),
          status: 'sent',
          sentAt: sentAt.toISOString(),
        },
      }),
    ),
  )

  await withSchool(async () => {
    const newsletter = await sending({ audience: 'newsletter' }, reader, docs[0]!.id)
    const course = await sending(
      { audience: 'session', session: session.id },
      email('nl-participant'),
    )
    for (let i = 0; i < 20; i++) {
      await processBroadcasts(payload)
      const { status } = await payload.findByID({
        collection: 'broadcasts',
        id: course,
        joins: false,
        overrideAccess: true,
      })
      if (status === 'sent') break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.ok(
      outbox.some((m) => m.to === email('nl-participant')),
      'participants must not wait',
    )
    assert.ok(!outbox.some((m) => m.to === reader), 'the newsletter went over its daily part')

    const summary = await (
      await summaryHandler({
        payload,
        user: { collection: 'users', email: admin.email },
        routeParams: { id: newsletter },
      } as unknown as PayloadRequest)
    ).json()
    assert.equal(summary.paused, true)
    assert.equal(summary.dailyShare, NEWSLETTER_DAILY)
    assert.equal(summary.pending, 1)
    // A day after the first of those emails — 23 hours from now.
    const hours = (Date.parse(summary.pausedUntil) - Date.now()) / 3_600_000
    assert.ok(hours > 22.9 && hours < 23.1, `${hours} h`)

    // The next day it goes on by itself.
    await payload.delete({
      collection: 'broadcast-deliveries',
      where: { and: [{ broadcast: { equals: earlier } }, { status: { equals: 'sent' } }] },
      overrideAccess: true,
    })
    await payload.update({
      collection: 'broadcasts',
      id: newsletter,
      data: { pausedUntil: new Date(Date.now() - 1000).toISOString() },
      context: { broadcastQueue: true },
      overrideAccess: true,
    })
    for (let i = 0; i < 20 && !outbox.some((m) => m.to === reader); i++) {
      await processBroadcasts(payload)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.ok(outbox.some((m) => m.to === reader))
  })
})

test('places per visitor: a dozen a day, a family’s form all or nothing, unused ones returned', async () => {
  forgetBookingLimits()
  const now = Date.now()
  const family = holdPlacesFor('1.2.3.4', 6, now)
  assert.equal(family.ok, true)
  assert.equal(holdPlacesFor('1.2.3.4', PLACES_PER_DAY - 6, now).ok, true)
  assert.equal(holdPlacesFor('1.2.3.4', 1, now).ok, false)
  // Four of the six were booked already (a second click): those come back.
  family.giveBack(4)
  assert.equal(holdPlacesFor('1.2.3.4', 5, now).ok, false)
  assert.equal(holdPlacesFor('1.2.3.4', 4, now).ok, true)
  assert.equal(holdPlacesFor('5.6.7.8', 1, now).ok, true, 'another visitor')
  assert.equal(holdPlacesFor(null, 100, now).ok, true, 'nobody to count')
  assert.equal(holdPlacesFor('1.2.3.4', 6, now + 12 * 3_600_000 + 1000).ok, true, 'half a day on')
  forgetBookingLimits()
})

test('many bookings at once: one email a day to the school, and nothing is blocked', async () => {
  await withSchool(async () => {
    forgetBookingLimits()
    const session = await makeSession((await makeCourse()).id, { capacity: null })
    for (let i = 0; i <= SURGE.hour; i++) await makeBooking(session.id, `surge-${i}`)
    outbox.length = 0
    await Promise.all([1, 2, 3].map(() => reportBookingSurge(payload)))
    await reportBookingSurge(payload)
    const sent = outbox.filter((m) => m.subject.startsWith('Dużo zapisów naraz'))
    assert.equal(sent.length, 1)
    assert.equal(sent[0]!.to, SCHOOL)
    assert.match(sent[0]!.text, /collections\/bookings\?sort=-createdAt/)
    forgetBookingLimits()
  })
})

test('newsletter form: many sign-ups of one address at once are one email', async () => {
  await withSchool(async () => {
    const address = email('nl-burst')
    await Promise.all(Array.from({ length: 8 }, () => subscribe(payload, address, 'pl')))
    assert.equal(outbox.filter((m) => m.to === address).length, 1)
  })
})

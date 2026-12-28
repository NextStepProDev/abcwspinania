import { APIError, type CollectionBeforeOperationHook, type CollectionConfig } from 'payload'

import { isAdmin } from '../lib/access'
import { panelResetLink, publicUrl } from '../lib/email/links'
import {
  panelAccountChangedEmail,
  panelAccountCreatedEmail,
  resetPasswordEmail,
} from '../lib/email/templates'
import { visitorKey } from '../lib/actionLimit'
import { countMail, mailLeft } from '../lib/mailBudget'
import { minimumOnReset, refuseShortPassword } from '../lib/passwordRule'

/**
 * The shortest panel password. Payload's own minimum is 3 characters, and one
 * account holds every participant's personal data (audit, 22.12.2026).
 */
export const PANEL_PASSWORD_MIN = 12

/** `req.context` key: this account's password is being changed in this update. */
const passwordChangedKey = (id: number | string) => `panelPasswordChanged:${id}`

/**
 * How long the panel's "set a new password" link works, in hours — also said
 * in the email. One hour is Payload's own default; set here so the email
 * cannot state a different time than the token really has.
 */
export const PANEL_RESET_LINK_HOURS = 1

/**
 * "Nie pamiętam hasła" in the panel sends an email to anyone who asks, with
 * the school's address in the form: a ceiling on them (`lib/mailBudget.ts`).
 * Asked before Payload looks the address up, so the refusal says nothing about
 * who has an account; counted where the email is made (`generateEmailHTML`).
 */
const resetEmailsLeft: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  if (operation === 'forgotPassword' && !(await mailLeft(req.payload, 'panel', req))) {
    throw new APIError(
      'Za dużo próśb o nowe hasło. Spróbuj jutro albo poproś drugą osobę z kontem, żeby ustawiła Ci hasło w „Kontach panelu”.',
      429,
      null,
      true,
    )
  }
  return args
}

/** The panel keeps a full name ("Imię i nazwisko"); the greeting needs the first. */
function firstNameOf(user: unknown): string | null {
  return (user as { name?: string | null } | null)?.name?.trim().split(/\s+/)[0] || null
}

/**
 * Admin panel accounts.
 *
 * A difference from Strapi worth remembering: there were TWO independent worlds
 * of users there (panel administrators and, separately, API users from the
 * users-permissions plugin) that knew nothing of each other. Here logging in is
 * an ordinary property of a collection (`auth: true`), so participant accounts
 * at the booking stage will simply be a second collection using the same
 * mechanism.
 */
export const Users: CollectionConfig = {
  slug: 'users',
  // Polish labels — without them Payload derives the name from the slug and
  // "Users" stuck out in the menu next to "Kursy", "Opinie" and "Wiadomości".
  // The client operates this panel, not a developer.
  labels: {
    singular: 'Konto',
    plural: 'Konta panelu',
  },
  admin: {
    useAsTitle: 'email',
    group: 'System',
  },
  auth: {
    // Payload's default cookie has no `Secure` flag (`collections/config/
    // defaults.js`): the panel's login, unlike a participant's
    // (`Customers.ts`), could be sent over plain http. HSTS makes that
    // unlikely, not impossible — the temporary domain has no
    // `includeSubDomains` and a first visit comes before any HSTS (audit,
    // 25.10.2026). Locally the panel runs on plain http, hence the condition.
    cookies: {
      sameSite: 'Lax',
      secure: process.env.NODE_ENV === 'production',
    },
    // Our own reset email, linking from `PUBLIC_URL`. Payload's default one
    // builds the link from the request's Host only when that origin is on the
    // CORS/CSRF allowlist (`utilities/getRequestOrigin.js`); we have no list
    // and deliberately no `serverURL` (CLAUDE.md, "Emails (Brevo)"), so the
    // link came out as a bare `/admin/reset/…` that no mail client can open.
    // Found 21.12.2026, when Krzysiek could not reset his panel password.
    forgotPassword: {
      expiration: PANEL_RESET_LINK_HOURS * 60 * 60 * 1000,
      // One link a minute per account, as for participants (Payload: 15 s).
      minRequestInterval: 60_000,
      generateEmailSubject: () => resetPasswordEmail('pl', { url: '', firstName: null }).subject,
      // Payload calls this once, right before sending.
      generateEmailHTML: async ({ token, user } = {}) => {
        countMail('panel', await visitorKey())
        return resetPasswordEmail('pl', {
          firstName: firstNameOf(user),
          url: panelResetLink(token ?? ''),
          validHours: PANEL_RESET_LINK_HOURS,
        }).html
      },
    },
  },
  // School accounts only. Payload's default would be "anyone logged in",
  // which from the booking stage on includes participants. The very first
  // account is still created through the panel's first-user screen: Payload
  // registers it with access checks skipped.
  access: {
    admin: isAdmin,
    create: isAdmin,
    read: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    // The owner is emailed after a change of password or address (decided
    // 13.10.2026). Payload's "Zmień hasło" does not ask for the current
    // password, so a panel left open on someone else's computer is enough to
    // take the account over — this is how the owner finds out. The email
    // points to "forgot password", whose link goes to the owner's inbox.
    //
    // The new password is only visible here, before Payload hashes it and
    // drops it from the data (`collections/operations/utilities/update.js`),
    // so this hook marks the change and `afterChange` sends. Keyed by id: one
    // request can update several accounts. A reset through the emailed link
    // runs no update hooks (`auth/operations/resetPassword.js`) and sends
    // nothing — that link already proved the inbox.
    // The plain password is in the data only here, before it is hashed. The
    // reset link needs its own hook (`lib/passwordRule.ts`).
    beforeValidate: [
      ({ data }) => {
        refuseShortPassword('users', PANEL_PASSWORD_MIN, data?.password)
        return data
      },
    ],
    beforeOperation: [minimumOnReset('users', PANEL_PASSWORD_MIN), resetEmailsLeft],
    beforeChange: [
      ({ data, operation, originalDoc, req }) => {
        if (
          operation === 'update' &&
          originalDoc &&
          typeof data.password === 'string' &&
          data.password
        ) {
          req.context[passwordChangedKey(originalDoc.id)] = true
        }
        // A reset link already sent would undo the change (audit, 29.12.2026):
        // after an address change it sits in the OLD inbox.
        if (
          operation === 'update' &&
          originalDoc &&
          (data.password || (data.email && data.email !== originalDoc.email))
        ) {
          return { ...data, resetPasswordToken: null, resetPasswordExpiration: null }
        }
        return data
      },
    ],
    afterChange: [
      // A new account opens every participant's data, and lasts after the
      // session that made it — the others are told (audit, 29.12.2026). Not
      // for one made outside the panel: the first account, a script.
      async ({ doc, operation, req }) => {
        if (operation !== 'create' || req.user?.collection !== 'users') return doc
        try {
          const { docs: others } = await req.payload.find({
            collection: 'users',
            where: { id: { not_equals: doc.id } },
            limit: 20,
            depth: 0,
            overrideAccess: true,
            req,
          })
          const email = panelAccountCreatedEmail({
            newEmail: doc.email,
            createdBy: req.user.email,
            createdAt: new Date(),
            usersUrl: `${publicUrl()}/admin/collections/users`,
          })
          for (const { email: to } of others) await req.payload.sendEmail({ to, ...email })
        } catch (err) {
          req.payload.logger.error({ err, user: doc.id }, 'new panel account email failed')
        }
        return doc
      },
      async ({ doc, previousDoc, operation, req }) => {
        if (operation !== 'update' || !previousDoc) return doc
        const password = req.context[passwordChangedKey(doc.id)] === true
        const emailChanged = previousDoc.email !== doc.email
        if (!password && !emailChanged) return doc
        const user = req.user
        const byOwner = user?.collection === 'users' && user.id === doc.id
        const email = panelAccountChangedEmail({
          name: doc.name,
          password,
          newEmail: emailChanged ? doc.email : null,
          changedAt: new Date(),
          changedBy: user && !byOwner ? user.email : null,
          forgotUrl: `${publicUrl()}/admin/forgot`,
        })
        // The OLD address first: after a takeover that changed it, the old
        // one is the owner's. A failed email is logged; the change stays.
        const to = [...new Set([previousDoc.email, doc.email])]
        for (const address of to) {
          try {
            await req.payload.sendEmail({
              to: address,
              subject: email.subject,
              html: email.html,
              text: email.text,
            })
          } catch (err) {
            req.payload.logger.error({ err, user: doc.id }, 'panel account change email failed')
          }
        }
        return doc
      },
    ],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      label: 'Imię i nazwisko',
    },
  ],
}

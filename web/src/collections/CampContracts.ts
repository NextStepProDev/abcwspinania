import type { CollectionConfig } from 'payload'

import { isAdmin } from '../lib/access'

/**
 * The camp contract exactly as it was emailed to the parent (29.12.2026).
 * Until then only the day and the price were kept and the rest was built from
 * the booking's current data on every download: after a new phone, a sibling
 * dropping out or a change of the text, the school held a different contract
 * than the parent, under the same date. Written and read by
 * `lib/sentContract.ts`.
 *
 * ⚠️ The PDF sits in the DATABASE, not in the uploads volume, on purpose: it
 * goes in the same transaction as its bookings and is always in the same
 * backup as they are — and a new file in the volume would make the nightly
 * backup copy every photo again (`deploy/abc-backup.sh`), each day somebody
 * signs up for a camp.
 *
 * It points at the bookings, not they at it: a relationship on the booking
 * would load the whole PDF wherever bookings are read with `depth`.
 */
export const CampContracts: CollectionConfig = {
  slug: 'camp-contracts',
  labels: { singular: 'Wysłana umowa', plural: 'Wysłane umowy' },
  // The school downloads it from the booking ("Pobierz umowę").
  admin: { hidden: true, useAsTitle: 'fileName' },
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  fields: [
    {
      // The children of the sign-up — one contract for all of them.
      name: 'bookings',
      type: 'relationship',
      relationTo: 'bookings',
      hasMany: true,
      required: true,
      label: 'Zapisy',
    },
    { name: 'fileName', type: 'text', required: true, label: 'Nazwa pliku' },
    {
      // False: it went out without the organiser's signature, and the school
      // is to send a signed one — which then takes this one's place.
      name: 'signed',
      type: 'checkbox',
      required: true,
      defaultValue: true,
      label: 'Z podpisem organizatora',
    },
    // Base64. Hidden: no list and no API answer carries it. `maxLength`, because
    // Payload refuses a text over 40 000 characters unless the field says more;
    // a contract is under a million (two whole fonts and the signature).
    { name: 'pdf', type: 'textarea', required: true, hidden: true, maxLength: 5_000_000 },
  ],
}

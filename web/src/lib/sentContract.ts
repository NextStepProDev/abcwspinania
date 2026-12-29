import { sql } from '@payloadcms/db-postgres'
import type { Payload, PayloadRequest } from 'payload'

import { txOf } from '@/lib/bookingService'

/** The contract as emailed (`collections/CampContracts.ts` says why it is kept). */

type Req = Partial<PayloadRequest>

export interface ContractFile {
  bytes: Uint8Array
  fileName: string
  signed: boolean
}

const asData = (contract: ContractFile) => ({
  fileName: contract.fileName,
  signed: contract.signed,
  pdf: Buffer.from(contract.bytes).toString('base64'),
})

/** Keeps the contract that went out for these children. */
export async function keepSentContract(
  payload: Payload,
  bookingIds: number[],
  contract: ContractFile,
): Promise<void> {
  await payload.create({
    collection: 'camp-contracts',
    data: { bookings: bookingIds, ...asData(contract) },
    depth: 0,
    overrideAccess: true,
  })
}

/** The kept contract of this child's sign-up, or null: none went out, or before 0.14.0. */
export async function sentContractOf(
  payload: Payload,
  bookingId: number,
): Promise<(ContractFile & { id: number }) | null> {
  const { docs } = await payload.find({
    collection: 'camp-contracts',
    where: { bookings: { in: [bookingId] } },
    sort: '-createdAt',
    limit: 1,
    depth: 0,
    overrideAccess: true,
    showHiddenFields: true,
  })
  const row = docs[0]
  if (!row) return null
  return {
    id: row.id,
    bytes: new Uint8Array(Buffer.from(row.pdf, 'base64')),
    fileName: row.fileName,
    signed: Boolean(row.signed),
  }
}

/** The signed contract in place of one that went out without the signature. */
export async function replaceUnsigned(
  payload: Payload,
  id: number,
  contract: ContractFile,
): Promise<void> {
  await payload.update({
    collection: 'camp-contracts',
    id,
    data: asData(contract),
    depth: 0,
    overrideAccess: true,
  })
}

/**
 * Deletes the contracts none of whose children are left in the database: a
 * contract goes with the last of them, and until then stays as it was signed.
 *
 * After the booking is deleted — the database has dropped the contract's link
 * to it by then. In one statement, never "read who is left, then write": two
 * siblings deleted with one click are deleted side by side, each saw the other,
 * and the contract stayed for good. A contract just being saved is not touched:
 * it and its links appear together, when their transaction ends.
 */
export async function deleteOrphanedContracts(payload: Payload, req?: Req): Promise<void> {
  const db = req ? await txOf(payload, req) : payload.db.drizzle
  await db.execute(sql`
    DELETE FROM camp_contracts c
    WHERE NOT EXISTS (SELECT 1 FROM camp_contracts_rels r WHERE r.parent_id = c.id)`)
}

/** For a booking that stays but loses its personal data: no longer part of any contract. */
export async function detachFromContract(payload: Payload, bookingId: number): Promise<void> {
  await payload.db.drizzle.execute(
    sql`DELETE FROM camp_contracts_rels WHERE bookings_id = ${bookingId}`,
  )
}

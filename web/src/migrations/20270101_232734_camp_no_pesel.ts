import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * A camp registration form for a child without a PESEL (02.01.2027).
 *
 * By hand: until now the school got round the required number by typing "brak"
 * in the panel — `up` turns that into the tick, `down` (the old column takes no
 * empty value) turns it back.
 */
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "camp_registrations" ALTER COLUMN "pesel" DROP NOT NULL;
  ALTER TABLE "camp_registrations" ADD COLUMN "no_pesel" boolean DEFAULT false;
  UPDATE "camp_registrations" SET "no_pesel" = true, "pesel" = NULL WHERE lower(btrim("pesel")) = 'brak';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   UPDATE "camp_registrations" SET "pesel" = 'brak' WHERE "pesel" IS NULL;
  ALTER TABLE "camp_registrations" ALTER COLUMN "pesel" SET NOT NULL;
  ALTER TABLE "camp_registrations" DROP COLUMN "no_pesel";`)
}

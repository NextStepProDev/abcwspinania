import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "camp_contracts" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"file_name" varchar NOT NULL,
  	"signed" boolean DEFAULT true NOT NULL,
  	"pdf" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "camp_contracts_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"bookings_id" integer
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "camp_contracts_id" integer;
  ALTER TABLE "camp_contracts_rels" ADD CONSTRAINT "camp_contracts_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."camp_contracts"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "camp_contracts_rels" ADD CONSTRAINT "camp_contracts_rels_bookings_fk" FOREIGN KEY ("bookings_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "camp_contracts_updated_at_idx" ON "camp_contracts" USING btree ("updated_at");
  CREATE INDEX "camp_contracts_created_at_idx" ON "camp_contracts" USING btree ("created_at");
  CREATE INDEX "camp_contracts_rels_order_idx" ON "camp_contracts_rels" USING btree ("order");
  CREATE INDEX "camp_contracts_rels_parent_idx" ON "camp_contracts_rels" USING btree ("parent_id");
  CREATE INDEX "camp_contracts_rels_path_idx" ON "camp_contracts_rels" USING btree ("path");
  CREATE INDEX "camp_contracts_rels_bookings_id_idx" ON "camp_contracts_rels" USING btree ("bookings_id");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_camp_contracts_fk" FOREIGN KEY ("camp_contracts_id") REFERENCES "public"."camp_contracts"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_camp_contracts_id_idx" ON "payload_locked_documents_rels" USING btree ("camp_contracts_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "camp_contracts" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "camp_contracts_rels" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "camp_contracts" CASCADE;
  DROP TABLE "camp_contracts_rels" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_camp_contracts_fk";
  
  DROP INDEX "payload_locked_documents_rels_camp_contracts_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "camp_contracts_id";`)
}

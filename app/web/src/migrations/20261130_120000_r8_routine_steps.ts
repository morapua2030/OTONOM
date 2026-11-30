import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * R8 (owner 2026-11-30): additive only, and safe to run twice (every statement checks first).
 * - sim-routines: a `steps` array (new tables for the document and its versions) and a `requires` select;
 *   the old `actions_ar` / `actions_en` columns stay, so a rollback to R7 still reads them.
 * - privacy-policy: `orders_approved_at` and `accounts_approved_at` (set by the server when a part is approved).
 * The generator also proposed DROP TABLE payload_locked_documents(_rels) because document locking is off in the config
 * (lockDocuments: false). Those drops are NOT part of this migration: nothing is dropped or renamed. The snapshot JSON
 * leaves the two tables out so later diffs do not propose the drop again; the tables stay in the database untouched.
 * Data (the steps of the 9 routines, `requires`, the two trigger texts) is written by scripts/r8-seed-routines.ts.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  DO $$ BEGIN CREATE TYPE "cms"."enum_sim_routines_steps_device" AS ENUM('light', 'ac', 'curtain', 'heater', 'fan', 'pump', 'garage', 'lock', 'none'); EXCEPTION WHEN duplicate_object THEN null; END $$;
  DO $$ BEGIN CREATE TYPE "cms"."enum_sim_routines_steps_room" AS ENUM('any', 'reception', 'bedroom', 'kitchen', 'bathroom', 'hall', 'garden', 'garage'); EXCEPTION WHEN duplicate_object THEN null; END $$;
  DO $$ BEGIN CREATE TYPE "cms"."enum_sim_routines_requires" AS ENUM('none', 'light', 'ac', 'curtain', 'heater', 'fan', 'pump', 'garage'); EXCEPTION WHEN duplicate_object THEN null; END $$;
  DO $$ BEGIN CREATE TYPE "cms"."enum__sim_routines_v_version_steps_device" AS ENUM('light', 'ac', 'curtain', 'heater', 'fan', 'pump', 'garage', 'lock', 'none'); EXCEPTION WHEN duplicate_object THEN null; END $$;
  DO $$ BEGIN CREATE TYPE "cms"."enum__sim_routines_v_version_steps_room" AS ENUM('any', 'reception', 'bedroom', 'kitchen', 'bathroom', 'hall', 'garden', 'garage'); EXCEPTION WHEN duplicate_object THEN null; END $$;
  DO $$ BEGIN CREATE TYPE "cms"."enum__sim_routines_v_version_requires" AS ENUM('none', 'light', 'ac', 'curtain', 'heater', 'fan', 'pump', 'garage'); EXCEPTION WHEN duplicate_object THEN null; END $$;
  CREATE TABLE IF NOT EXISTS "cms"."sim_routines_steps" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"device" "cms"."enum_sim_routines_steps_device" DEFAULT 'none',
  	"room" "cms"."enum_sim_routines_steps_room" DEFAULT 'any',
  	"text_ar" varchar,
  	"text_en" varchar
  );
  CREATE TABLE IF NOT EXISTS "cms"."_sim_routines_v_version_steps" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"device" "cms"."enum__sim_routines_v_version_steps_device" DEFAULT 'none',
  	"room" "cms"."enum__sim_routines_v_version_steps_room" DEFAULT 'any',
  	"text_ar" varchar,
  	"text_en" varchar,
  	"_uuid" varchar
  );
  ALTER TABLE "cms"."sim_routines" ADD COLUMN IF NOT EXISTS "requires" "cms"."enum_sim_routines_requires" DEFAULT 'none';
  ALTER TABLE "cms"."_sim_routines_v" ADD COLUMN IF NOT EXISTS "version_requires" "cms"."enum__sim_routines_v_version_requires" DEFAULT 'none';
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN IF NOT EXISTS "orders_approved_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN IF NOT EXISTS "accounts_approved_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN IF NOT EXISTS "version_orders_approved_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN IF NOT EXISTS "version_accounts_approved_at" timestamp(3) with time zone;
  DO $$ BEGIN ALTER TABLE "cms"."sim_routines_steps" ADD CONSTRAINT "sim_routines_steps_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."sim_routines"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;
  DO $$ BEGIN ALTER TABLE "cms"."_sim_routines_v_version_steps" ADD CONSTRAINT "_sim_routines_v_version_steps_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."_sim_routines_v"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN null; END $$;
  CREATE INDEX IF NOT EXISTS "sim_routines_steps_order_idx" ON "cms"."sim_routines_steps" USING btree ("_order");
  CREATE INDEX IF NOT EXISTS "sim_routines_steps_parent_id_idx" ON "cms"."sim_routines_steps" USING btree ("_parent_id");
  CREATE INDEX IF NOT EXISTS "_sim_routines_v_version_steps_order_idx" ON "cms"."_sim_routines_v_version_steps" USING btree ("_order");
  CREATE INDEX IF NOT EXISTS "_sim_routines_v_version_steps_parent_id_idx" ON "cms"."_sim_routines_v_version_steps" USING btree ("_parent_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Not used by the release (rollback keeps the additive columns). Removes only what up() added.
  await db.execute(sql`
  DROP TABLE IF EXISTS "cms"."sim_routines_steps" CASCADE;
  DROP TABLE IF EXISTS "cms"."_sim_routines_v_version_steps" CASCADE;
  ALTER TABLE "cms"."sim_routines" DROP COLUMN IF EXISTS "requires";
  ALTER TABLE "cms"."_sim_routines_v" DROP COLUMN IF EXISTS "version_requires";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN IF EXISTS "orders_approved_at";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN IF EXISTS "accounts_approved_at";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN IF EXISTS "version_orders_approved_at";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN IF EXISTS "version_accounts_approved_at";
  DROP TYPE IF EXISTS "cms"."enum_sim_routines_steps_device";
  DROP TYPE IF EXISTS "cms"."enum_sim_routines_steps_room";
  DROP TYPE IF EXISTS "cms"."enum_sim_routines_requires";
  DROP TYPE IF EXISTS "cms"."enum__sim_routines_v_version_steps_device";
  DROP TYPE IF EXISTS "cms"."enum__sim_routines_v_version_steps_room";
  DROP TYPE IF EXISTS "cms"."enum__sim_routines_v_version_requires";`)
}

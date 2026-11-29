import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'
import { PRIVACY_ACCOUNTS_DRAFT } from '../lib/store-drafts.ts'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "cms"."enum_customers_login_method" AS ENUM('email', 'google');
  CREATE TABLE "cms"."customers" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"email" varchar NOT NULL,
  	"name" varchar,
  	"login_method" "cms"."enum_customers_login_method" NOT NULL,
  	"phone" varchar,
  	"governorate" varchar,
  	"area" varchar,
  	"address" varchar,
  	"last_login_at" timestamp(3) with time zone,
  	"google_sub" varchar,
  	"session_version" numeric DEFAULT 0,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "cms"."orders" ADD COLUMN "confirmed_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."orders" ADD COLUMN "shipped_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."orders" ADD COLUMN "delivered_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."orders" ADD COLUMN "cancelled_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."orders" ADD COLUMN "confirmed_by" varchar;
  ALTER TABLE "cms"."orders" ADD COLUMN "shipped_by" varchar;
  ALTER TABLE "cms"."orders" ADD COLUMN "delivered_by" varchar;
  ALTER TABLE "cms"."orders" ADD COLUMN "cancelled_by" varchar;
  ALTER TABLE "cms"."orders" ADD COLUMN "customer_id" integer;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_confirmed_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_shipped_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_delivered_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_cancelled_at" timestamp(3) with time zone;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_confirmed_by" varchar;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_shipped_by" varchar;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_delivered_by" varchar;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_cancelled_by" varchar;
  ALTER TABLE "cms"."_orders_v" ADD COLUMN "version_customer_id" integer;
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN "accounts_section_ar" varchar;
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN "accounts_section_en" varchar;
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN "accounts_approved" boolean DEFAULT false;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN "version_accounts_section_ar" varchar;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN "version_accounts_section_en" varchar;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN "version_accounts_approved" boolean DEFAULT false;
  CREATE UNIQUE INDEX "customers_email_idx" ON "cms"."customers" USING btree ("email");
  CREATE INDEX "customers_google_sub_idx" ON "cms"."customers" USING btree ("google_sub");
  CREATE INDEX "customers_updated_at_idx" ON "cms"."customers" USING btree ("updated_at");
  CREATE INDEX "customers_created_at_idx" ON "cms"."customers" USING btree ("created_at");
  ALTER TABLE "cms"."orders" ADD CONSTRAINT "orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "cms"."customers"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "cms"."_orders_v" ADD CONSTRAINT "_orders_v_version_customer_id_customers_id_fk" FOREIGN KEY ("version_customer_id") REFERENCES "cms"."customers"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "orders_customer_idx" ON "cms"."orders" USING btree ("customer_id");
  CREATE INDEX "_orders_v_version_version_customer_idx" ON "cms"."_orders_v" USING btree ("version_customer_id");`)
  // R6 data (owner 2026-11-29): the privacy «الحسابات» part as an UNAPPROVED draft; accounts stay hidden until the
  // OWNER approves it. Nothing else changes (additive columns only; existing orders keep empty timestamps).
  await db.execute(sql`UPDATE "cms"."privacy_policy" SET "accounts_section_ar" = ${PRIVACY_ACCOUNTS_DRAFT.ar}, "accounts_section_en" = ${PRIVACY_ACCOUNTS_DRAFT.en}, "accounts_approved" = false WHERE "accounts_section_ar" IS NULL`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "cms"."customers" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "cms"."customers" CASCADE;
  ALTER TABLE "cms"."orders" DROP CONSTRAINT "orders_customer_id_customers_id_fk";
  
  ALTER TABLE "cms"."_orders_v" DROP CONSTRAINT "_orders_v_version_customer_id_customers_id_fk";
  
  DROP INDEX "cms"."orders_customer_idx";
  DROP INDEX "cms"."_orders_v_version_version_customer_idx";
  ALTER TABLE "cms"."orders" DROP COLUMN "confirmed_at";
  ALTER TABLE "cms"."orders" DROP COLUMN "shipped_at";
  ALTER TABLE "cms"."orders" DROP COLUMN "delivered_at";
  ALTER TABLE "cms"."orders" DROP COLUMN "cancelled_at";
  ALTER TABLE "cms"."orders" DROP COLUMN "confirmed_by";
  ALTER TABLE "cms"."orders" DROP COLUMN "shipped_by";
  ALTER TABLE "cms"."orders" DROP COLUMN "delivered_by";
  ALTER TABLE "cms"."orders" DROP COLUMN "cancelled_by";
  ALTER TABLE "cms"."orders" DROP COLUMN "customer_id";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_confirmed_at";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_shipped_at";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_delivered_at";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_cancelled_at";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_confirmed_by";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_shipped_by";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_delivered_by";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_cancelled_by";
  ALTER TABLE "cms"."_orders_v" DROP COLUMN "version_customer_id";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN "accounts_section_ar";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN "accounts_section_en";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN "accounts_approved";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN "version_accounts_section_ar";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN "version_accounts_section_en";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN "version_accounts_approved";
  DROP TYPE "cms"."enum_customers_login_method";`)
}

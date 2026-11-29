import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'
import { PRIVACY_ORDERS_DRAFT, RETURNS_DRAFT } from '../lib/store-drafts.ts'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "cms"."enum_orders_items_model" AS ENUM('4r', '6r', '16r');
  CREATE TYPE "cms"."enum_orders_governorate" AS ENUM('cairo', 'giza', 'alexandria', 'qalyubia', 'sharqia', 'dakahlia', 'gharbia', 'monufia', 'beheira', 'kafr-el-sheikh', 'damietta', 'port-said', 'ismailia', 'suez', 'north-sinai', 'south-sinai', 'red-sea', 'matrouh', 'new-valley', 'faiyum', 'beni-suef', 'minya', 'asyut', 'sohag', 'qena', 'luxor', 'aswan');
  CREATE TYPE "cms"."enum_orders_payment" AS ENUM('cod', 'vodafone_cash', 'instapay');
  CREATE TYPE "cms"."enum_orders_status" AS ENUM('NEW', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED');
  CREATE TYPE "cms"."enum_orders_payment_status" AS ENUM('PENDING', 'PAID');
  CREATE TYPE "cms"."enum_orders_alert_status" AS ENUM('SENT', 'FAILED', 'NOT_CONFIGURED');
  CREATE TYPE "cms"."enum_orders_locale" AS ENUM('ar', 'en');
  CREATE TYPE "cms"."enum__orders_v_version_items_model" AS ENUM('4r', '6r', '16r');
  CREATE TYPE "cms"."enum__orders_v_version_governorate" AS ENUM('cairo', 'giza', 'alexandria', 'qalyubia', 'sharqia', 'dakahlia', 'gharbia', 'monufia', 'beheira', 'kafr-el-sheikh', 'damietta', 'port-said', 'ismailia', 'suez', 'north-sinai', 'south-sinai', 'red-sea', 'matrouh', 'new-valley', 'faiyum', 'beni-suef', 'minya', 'asyut', 'sohag', 'qena', 'luxor', 'aswan');
  CREATE TYPE "cms"."enum__orders_v_version_payment" AS ENUM('cod', 'vodafone_cash', 'instapay');
  CREATE TYPE "cms"."enum__orders_v_version_status" AS ENUM('NEW', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED');
  CREATE TYPE "cms"."enum__orders_v_version_payment_status" AS ENUM('PENDING', 'PAID');
  CREATE TYPE "cms"."enum__orders_v_version_alert_status" AS ENUM('SENT', 'FAILED', 'NOT_CONFIGURED');
  CREATE TYPE "cms"."enum__orders_v_version_locale" AS ENUM('ar', 'en');
  CREATE TYPE "cms"."enum_store_settings_fees_governorate" AS ENUM('cairo', 'giza', 'alexandria', 'qalyubia', 'sharqia', 'dakahlia', 'gharbia', 'monufia', 'beheira', 'kafr-el-sheikh', 'damietta', 'port-said', 'ismailia', 'suez', 'north-sinai', 'south-sinai', 'red-sea', 'matrouh', 'new-valley', 'faiyum', 'beni-suef', 'minya', 'asyut', 'sohag', 'qena', 'luxor', 'aswan');
  CREATE TYPE "cms"."enum__store_settings_v_version_fees_governorate" AS ENUM('cairo', 'giza', 'alexandria', 'qalyubia', 'sharqia', 'dakahlia', 'gharbia', 'monufia', 'beheira', 'kafr-el-sheikh', 'damietta', 'port-said', 'ismailia', 'suez', 'north-sinai', 'south-sinai', 'red-sea', 'matrouh', 'new-valley', 'faiyum', 'beni-suef', 'minya', 'asyut', 'sohag', 'qena', 'luxor', 'aswan');
  CREATE TABLE "cms"."orders_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"model" "cms"."enum_orders_items_model" NOT NULL,
  	"qty" numeric NOT NULL,
  	"unit_egp" numeric NOT NULL,
  	"line_egp" numeric NOT NULL
  );
  
  CREATE TABLE "cms"."orders_notes" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar NOT NULL,
  	"by" varchar,
  	"at" timestamp(3) with time zone
  );
  
  CREATE TABLE "cms"."orders" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"code" varchar NOT NULL,
  	"name" varchar NOT NULL,
  	"phone" varchar NOT NULL,
  	"email" varchar,
  	"governorate" "cms"."enum_orders_governorate" NOT NULL,
  	"area" varchar NOT NULL,
  	"address" varchar NOT NULL,
  	"note" varchar,
  	"subtotal_egp" numeric NOT NULL,
  	"delivery_egp" numeric NOT NULL,
  	"total_egp" numeric NOT NULL,
  	"payment" "cms"."enum_orders_payment" NOT NULL,
  	"status" "cms"."enum_orders_status" DEFAULT 'NEW' NOT NULL,
  	"payment_status" "cms"."enum_orders_payment_status" DEFAULT 'PENDING' NOT NULL,
  	"paid_by" varchar,
  	"paid_at" timestamp(3) with time zone,
  	"alert_status" "cms"."enum_orders_alert_status",
  	"locale" "cms"."enum_orders_locale" NOT NULL,
  	"consent_at" timestamp(3) with time zone NOT NULL,
  	"idempotency_key" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."_orders_v_version_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"model" "cms"."enum__orders_v_version_items_model" NOT NULL,
  	"qty" numeric NOT NULL,
  	"unit_egp" numeric NOT NULL,
  	"line_egp" numeric NOT NULL,
  	"_uuid" varchar
  );
  
  CREATE TABLE "cms"."_orders_v_version_notes" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar NOT NULL,
  	"by" varchar,
  	"at" timestamp(3) with time zone,
  	"_uuid" varchar
  );
  
  CREATE TABLE "cms"."_orders_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_code" varchar NOT NULL,
  	"version_name" varchar NOT NULL,
  	"version_phone" varchar NOT NULL,
  	"version_email" varchar,
  	"version_governorate" "cms"."enum__orders_v_version_governorate" NOT NULL,
  	"version_area" varchar NOT NULL,
  	"version_address" varchar NOT NULL,
  	"version_note" varchar,
  	"version_subtotal_egp" numeric NOT NULL,
  	"version_delivery_egp" numeric NOT NULL,
  	"version_total_egp" numeric NOT NULL,
  	"version_payment" "cms"."enum__orders_v_version_payment" NOT NULL,
  	"version_status" "cms"."enum__orders_v_version_status" DEFAULT 'NEW' NOT NULL,
  	"version_payment_status" "cms"."enum__orders_v_version_payment_status" DEFAULT 'PENDING' NOT NULL,
  	"version_paid_by" varchar,
  	"version_paid_at" timestamp(3) with time zone,
  	"version_alert_status" "cms"."enum__orders_v_version_alert_status",
  	"version_locale" "cms"."enum__orders_v_version_locale" NOT NULL,
  	"version_consent_at" timestamp(3) with time zone NOT NULL,
  	"version_idempotency_key" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."returns_policy" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"body_ar" varchar NOT NULL,
  	"body_en" varchar NOT NULL,
  	"last_updated" timestamp(3) with time zone,
  	"approved" boolean DEFAULT false,
  	"approved_by" varchar,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "cms"."_returns_policy_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"version_body_ar" varchar NOT NULL,
  	"version_body_en" varchar NOT NULL,
  	"version_last_updated" timestamp(3) with time zone,
  	"version_approved" boolean DEFAULT false,
  	"version_approved_by" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "cms"."store_settings_fees" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"governorate" "cms"."enum_store_settings_fees_governorate" NOT NULL,
  	"fee_egp" numeric DEFAULT 0 NOT NULL
  );
  
  CREATE TABLE "cms"."store_settings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"open" boolean DEFAULT true,
  	"free_delivery" boolean DEFAULT true,
  	"cod" boolean DEFAULT true,
  	"vodafone_cash" boolean DEFAULT true,
  	"instapay" boolean DEFAULT true,
  	"vodafone_number" varchar,
  	"instapay_handle" varchar,
  	"alert_on" boolean DEFAULT true,
  	"alert_phone" varchar,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "cms"."_store_settings_v_version_fees" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"governorate" "cms"."enum__store_settings_v_version_fees_governorate" NOT NULL,
  	"fee_egp" numeric DEFAULT 0 NOT NULL,
  	"_uuid" varchar
  );
  
  CREATE TABLE "cms"."_store_settings_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"version_open" boolean DEFAULT true,
  	"version_free_delivery" boolean DEFAULT true,
  	"version_cod" boolean DEFAULT true,
  	"version_vodafone_cash" boolean DEFAULT true,
  	"version_instapay" boolean DEFAULT true,
  	"version_vodafone_number" varchar,
  	"version_instapay_handle" varchar,
  	"version_alert_on" boolean DEFAULT true,
  	"version_alert_phone" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "cms"."catalog_controllers" ADD COLUMN "price_egp" numeric;
  ALTER TABLE "cms"."catalog_controllers" ADD COLUMN "available" boolean DEFAULT true;
  ALTER TABLE "cms"."_catalog_controllers_v" ADD COLUMN "version_price_egp" numeric;
  ALTER TABLE "cms"."_catalog_controllers_v" ADD COLUMN "version_available" boolean DEFAULT true;
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN "orders_section_ar" varchar;
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN "orders_section_en" varchar;
  ALTER TABLE "cms"."privacy_policy" ADD COLUMN "orders_approved" boolean DEFAULT false;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN "version_orders_section_ar" varchar;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN "version_orders_section_en" varchar;
  ALTER TABLE "cms"."_privacy_policy_v" ADD COLUMN "version_orders_approved" boolean DEFAULT false;
  ALTER TABLE "cms"."orders_items" ADD CONSTRAINT "orders_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."orders"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."orders_notes" ADD CONSTRAINT "orders_notes_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."orders"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."_orders_v_version_items" ADD CONSTRAINT "_orders_v_version_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."_orders_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."_orders_v_version_notes" ADD CONSTRAINT "_orders_v_version_notes_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."_orders_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."_orders_v" ADD CONSTRAINT "_orders_v_parent_id_orders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."orders"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "cms"."store_settings_fees" ADD CONSTRAINT "store_settings_fees_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."store_settings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "cms"."_store_settings_v_version_fees" ADD CONSTRAINT "_store_settings_v_version_fees_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."_store_settings_v"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "orders_items_order_idx" ON "cms"."orders_items" USING btree ("_order");
  CREATE INDEX "orders_items_parent_id_idx" ON "cms"."orders_items" USING btree ("_parent_id");
  CREATE INDEX "orders_notes_order_idx" ON "cms"."orders_notes" USING btree ("_order");
  CREATE INDEX "orders_notes_parent_id_idx" ON "cms"."orders_notes" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "orders_code_idx" ON "cms"."orders" USING btree ("code");
  CREATE INDEX "orders_phone_idx" ON "cms"."orders" USING btree ("phone");
  CREATE UNIQUE INDEX "orders_idempotency_key_idx" ON "cms"."orders" USING btree ("idempotency_key");
  CREATE INDEX "orders_updated_at_idx" ON "cms"."orders" USING btree ("updated_at");
  CREATE INDEX "orders_created_at_idx" ON "cms"."orders" USING btree ("created_at");
  CREATE INDEX "_orders_v_version_items_order_idx" ON "cms"."_orders_v_version_items" USING btree ("_order");
  CREATE INDEX "_orders_v_version_items_parent_id_idx" ON "cms"."_orders_v_version_items" USING btree ("_parent_id");
  CREATE INDEX "_orders_v_version_notes_order_idx" ON "cms"."_orders_v_version_notes" USING btree ("_order");
  CREATE INDEX "_orders_v_version_notes_parent_id_idx" ON "cms"."_orders_v_version_notes" USING btree ("_parent_id");
  CREATE INDEX "_orders_v_parent_idx" ON "cms"."_orders_v" USING btree ("parent_id");
  CREATE INDEX "_orders_v_version_version_code_idx" ON "cms"."_orders_v" USING btree ("version_code");
  CREATE INDEX "_orders_v_version_version_phone_idx" ON "cms"."_orders_v" USING btree ("version_phone");
  CREATE INDEX "_orders_v_version_version_idempotency_key_idx" ON "cms"."_orders_v" USING btree ("version_idempotency_key");
  CREATE INDEX "_orders_v_version_version_updated_at_idx" ON "cms"."_orders_v" USING btree ("version_updated_at");
  CREATE INDEX "_orders_v_version_version_created_at_idx" ON "cms"."_orders_v" USING btree ("version_created_at");
  CREATE INDEX "_orders_v_created_at_idx" ON "cms"."_orders_v" USING btree ("created_at");
  CREATE INDEX "_orders_v_updated_at_idx" ON "cms"."_orders_v" USING btree ("updated_at");
  CREATE INDEX "_returns_policy_v_created_at_idx" ON "cms"."_returns_policy_v" USING btree ("created_at");
  CREATE INDEX "_returns_policy_v_updated_at_idx" ON "cms"."_returns_policy_v" USING btree ("updated_at");
  CREATE INDEX "store_settings_fees_order_idx" ON "cms"."store_settings_fees" USING btree ("_order");
  CREATE INDEX "store_settings_fees_parent_id_idx" ON "cms"."store_settings_fees" USING btree ("_parent_id");
  CREATE INDEX "_store_settings_v_version_fees_order_idx" ON "cms"."_store_settings_v_version_fees" USING btree ("_order");
  CREATE INDEX "_store_settings_v_version_fees_parent_id_idx" ON "cms"."_store_settings_v_version_fees" USING btree ("_parent_id");
  CREATE INDEX "_store_settings_v_created_at_idx" ON "cms"."_store_settings_v" USING btree ("created_at");
  CREATE INDEX "_store_settings_v_updated_at_idx" ON "cms"."_store_settings_v" USING btree ("updated_at");`)
  // R5 data (owner 2026-11-29): prices 4R 4,000 / 6R 5,000 / 16R 8,000 EGP, all available; the store settings row
  // (open, free delivery, all three methods on, empty wallet details and alert number); the two texts as unapproved
  // drafts. Nothing here makes the checkout visible: it needs the owner's approval of both texts.
  await db.execute(sql`
  UPDATE "cms"."catalog_controllers" SET "price_egp" = CASE "model" WHEN '4r' THEN 4000 WHEN '6r' THEN 5000 WHEN '16r' THEN 8000 END, "available" = true WHERE "model" IN ('4r', '6r', '16r');
  UPDATE "cms"."_catalog_controllers_v" v SET "version_price_egp" = c."price_egp", "version_available" = true FROM "cms"."catalog_controllers" c WHERE v."parent_id" = c."id" AND v."latest" = true;
  INSERT INTO "cms"."store_settings" ("open", "free_delivery", "cod", "vodafone_cash", "instapay", "alert_on", "updated_at", "created_at")
    SELECT true, true, true, true, true, true, now(), now() WHERE NOT EXISTS (SELECT 1 FROM "cms"."store_settings");`)
  await db.execute(sql`INSERT INTO "cms"."returns_policy" ("body_ar", "body_en", "approved", "updated_at", "created_at")
    SELECT ${RETURNS_DRAFT.ar}, ${RETURNS_DRAFT.en}, false, now(), now() WHERE NOT EXISTS (SELECT 1 FROM "cms"."returns_policy")`)
  await db.execute(sql`UPDATE "cms"."privacy_policy" SET "orders_section_ar" = ${PRIVACY_ORDERS_DRAFT.ar}, "orders_section_en" = ${PRIVACY_ORDERS_DRAFT.en}, "orders_approved" = false WHERE "orders_section_ar" IS NULL`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "cms"."orders_items" CASCADE;
  DROP TABLE "cms"."orders_notes" CASCADE;
  DROP TABLE "cms"."orders" CASCADE;
  DROP TABLE "cms"."_orders_v_version_items" CASCADE;
  DROP TABLE "cms"."_orders_v_version_notes" CASCADE;
  DROP TABLE "cms"."_orders_v" CASCADE;
  DROP TABLE "cms"."returns_policy" CASCADE;
  DROP TABLE "cms"."_returns_policy_v" CASCADE;
  DROP TABLE "cms"."store_settings_fees" CASCADE;
  DROP TABLE "cms"."store_settings" CASCADE;
  DROP TABLE "cms"."_store_settings_v_version_fees" CASCADE;
  DROP TABLE "cms"."_store_settings_v" CASCADE;
  ALTER TABLE "cms"."catalog_controllers" DROP COLUMN "price_egp";
  ALTER TABLE "cms"."catalog_controllers" DROP COLUMN "available";
  ALTER TABLE "cms"."_catalog_controllers_v" DROP COLUMN "version_price_egp";
  ALTER TABLE "cms"."_catalog_controllers_v" DROP COLUMN "version_available";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN "orders_section_ar";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN "orders_section_en";
  ALTER TABLE "cms"."privacy_policy" DROP COLUMN "orders_approved";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN "version_orders_section_ar";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN "version_orders_section_en";
  ALTER TABLE "cms"."_privacy_policy_v" DROP COLUMN "version_orders_approved";
  DROP TYPE "cms"."enum_orders_items_model";
  DROP TYPE "cms"."enum_orders_governorate";
  DROP TYPE "cms"."enum_orders_payment";
  DROP TYPE "cms"."enum_orders_status";
  DROP TYPE "cms"."enum_orders_payment_status";
  DROP TYPE "cms"."enum_orders_alert_status";
  DROP TYPE "cms"."enum_orders_locale";
  DROP TYPE "cms"."enum__orders_v_version_items_model";
  DROP TYPE "cms"."enum__orders_v_version_governorate";
  DROP TYPE "cms"."enum__orders_v_version_payment";
  DROP TYPE "cms"."enum__orders_v_version_status";
  DROP TYPE "cms"."enum__orders_v_version_payment_status";
  DROP TYPE "cms"."enum__orders_v_version_alert_status";
  DROP TYPE "cms"."enum__orders_v_version_locale";
  DROP TYPE "cms"."enum_store_settings_fees_governorate";
  DROP TYPE "cms"."enum__store_settings_v_version_fees_governorate";`)
}

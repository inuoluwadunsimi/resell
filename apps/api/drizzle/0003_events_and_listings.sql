-- Fuzzy text search for event names.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "public"."event_category" AS ENUM('concert', 'festival', 'comedy', 'sports', 'theatre', 'conference', 'party', 'other');--> statement-breakpoint
CREATE TYPE "public"."fingerprint_kind" AS ENUM('barcode', 'file');--> statement-breakpoint
CREATE TYPE "public"."listing_status" AS ENUM('draft', 'active', 'sold', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."listing_type" AS ENUM('fixed', 'auction');--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"venue" text NOT NULL,
	"city" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"category" "event_category" NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"type" "listing_type" NOT NULL,
	"status" "listing_status" DEFAULT 'draft' NOT NULL,
	"ticket_count" integer NOT NULL,
	"ticket_type" text NOT NULL,
	"seat_info" text,
	"face_value_kobo" bigint,
	"description" text,
	"price_kobo" bigint,
	"start_price_kobo" bigint,
	"reserve_price_kobo" bigint,
	"min_increment_kobo" bigint,
	"auction_ends_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listings_ticket_count" CHECK ("listings"."ticket_count" between 1 and 10),
	CONSTRAINT "listings_type_fields" CHECK (("listings"."type" = 'fixed' and "listings"."price_kobo" is not null)
       or ("listings"."type" = 'auction' and "listings"."start_price_kobo" is not null and "listings"."min_increment_kobo" is not null and "listings"."auction_ends_at" is not null)),
	CONSTRAINT "listings_reserve" CHECK ("listings"."reserve_price_kobo" is null or "listings"."reserve_price_kobo" >= "listings"."start_price_kobo")
);
--> statement-breakpoint
CREATE TABLE "ticket_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"listing_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"barcode_detected" boolean NOT NULL,
	"barcode_formats" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_fingerprints" (
	"asset_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"kind" "fingerprint_kind" NOT NULL,
	"hash" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_assets" ADD CONSTRAINT "ticket_assets_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_fingerprints" ADD CONSTRAINT "ticket_fingerprints_asset_id_ticket_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."ticket_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_fingerprints" ADD CONSTRAINT "ticket_fingerprints_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_starts_at_idx" ON "events" USING btree ("starts_at");--> statement-breakpoint
CREATE INDEX "events_city_idx" ON "events" USING btree (lower("city"));--> statement-breakpoint
CREATE INDEX "events_name_trgm_idx" ON "events" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "listings_event_status_idx" ON "listings" USING btree ("event_id","status");--> statement-breakpoint
CREATE INDEX "listings_seller_status_idx" ON "listings" USING btree ("seller_id","status");--> statement-breakpoint
CREATE INDEX "ticket_assets_listing_idx" ON "ticket_assets" USING btree ("listing_id");--> statement-breakpoint
CREATE INDEX "ticket_fingerprints_hash_idx" ON "ticket_fingerprints" USING btree ("hash");--> statement-breakpoint
CREATE INDEX "ticket_fingerprints_listing_idx" ON "ticket_fingerprints" USING btree ("listing_id");
CREATE TYPE "public"."refund_status" AS ENUM('pending', 'processing', 'processed', 'failed', 'needs_review');--> statement-breakpoint
CREATE TYPE "public"."bid_funding_status" AS ENUM('pending', 'held', 'applied', 'released', 'refunded', 'void');--> statement-breakpoint
CREATE TYPE "public"."bid_status" AS ENUM('active', 'withdrawn', 'won', 'lost');--> statement-breakpoint
CREATE TYPE "public"."funding_source" AS ENUM('wallet', 'paystack');--> statement-breakpoint
ALTER TYPE "public"."payment_purpose" ADD VALUE 'bid';--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'auction';--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_kobo" bigint NOT NULL,
	"reason" text NOT NULL,
	"status" "refund_status" DEFAULT 'pending' NOT NULL,
	"paystack_refund_id" bigint,
	"attempts" integer DEFAULT 0 NOT NULL,
	"failure_reason" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_reference_unique" UNIQUE("reference"),
	CONSTRAINT "refunds_paymentId_unique" UNIQUE("payment_id"),
	CONSTRAINT "refunds_amount_positive" CHECK ("refunds"."amount_kobo" > 0)
);
--> statement-breakpoint
CREATE TABLE "bid_fundings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bid_id" uuid NOT NULL,
	"source" "funding_source" NOT NULL,
	"status" "bid_funding_status" NOT NULL,
	"amount_kobo" bigint NOT NULL,
	"bid_kobo" bigint NOT NULL,
	"base_held_kobo" bigint NOT NULL,
	"payment_id" uuid,
	"refund_id" uuid,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bid_fundings_paymentId_unique" UNIQUE("payment_id"),
	CONSTRAINT "bid_fundings_amount_positive" CHECK ("bid_fundings"."amount_kobo" > 0),
	CONSTRAINT "bid_fundings_source_payment" CHECK (("bid_fundings"."source" = 'paystack') = ("bid_fundings"."payment_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "bid_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"listing_id" uuid NOT NULL,
	"bidder_id" uuid NOT NULL,
	"amount_kobo" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bids" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"bidder_id" uuid NOT NULL,
	"status" "bid_status" DEFAULT 'active' NOT NULL,
	"amount_kobo" bigint DEFAULT 0 NOT NULL,
	"held_kobo" bigint DEFAULT 0 NOT NULL,
	"amount_set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bids_held_non_negative" CHECK ("bids"."held_kobo" >= 0 and "bids"."amount_kobo" >= 0)
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "listing_id" uuid;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bid_fundings" ADD CONSTRAINT "bid_fundings_bid_id_bids_id_fk" FOREIGN KEY ("bid_id") REFERENCES "public"."bids"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bid_fundings" ADD CONSTRAINT "bid_fundings_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bid_fundings" ADD CONSTRAINT "bid_fundings_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bid_history" ADD CONSTRAINT "bid_history_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bid_history" ADD CONSTRAINT "bid_history_bidder_id_users_id_fk" FOREIGN KEY ("bidder_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_bidder_id_users_id_fk" FOREIGN KEY ("bidder_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "refunds_user_idx" ON "refunds" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "refunds_open_idx" ON "refunds" USING btree ("updated_at") WHERE "refunds"."status" in ('pending', 'processing');--> statement-breakpoint
CREATE INDEX "bid_fundings_bid_idx" ON "bid_fundings" USING btree ("bid_id");--> statement-breakpoint
CREATE INDEX "bid_fundings_pending_idx" ON "bid_fundings" USING btree ("expires_at") WHERE "bid_fundings"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "bid_history_listing_idx" ON "bid_history" USING btree ("listing_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "bids_listing_bidder_uq" ON "bids" USING btree ("listing_id","bidder_id");--> statement-breakpoint
CREATE INDEX "bids_bidder_idx" ON "bids" USING btree ("bidder_id","updated_at");--> statement-breakpoint
CREATE INDEX "bids_listing_amount_idx" ON "bids" USING btree ("listing_id","amount_kobo") WHERE "bids"."status" = 'active';--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Bid history is the public record of an auction: append-only.
CREATE TRIGGER "bid_history_append_only" BEFORE UPDATE OR DELETE ON "bid_history" FOR EACH ROW EXECUTE FUNCTION "ledger_reject_change"();

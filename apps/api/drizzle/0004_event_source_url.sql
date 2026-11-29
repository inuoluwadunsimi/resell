ALTER TABLE "events" ADD COLUMN "source_url" text;--> statement-breakpoint
CREATE UNIQUE INDEX "events_source_url_uq" ON "events" USING btree ("source_url") WHERE "events"."source_url" is not null;
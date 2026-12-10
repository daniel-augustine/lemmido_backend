ALTER TABLE "users" ADD COLUMN "customer_account" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Existing helpers and admins start without a customer account: a helper adds one
-- by signing up with their helper username, email and password
UPDATE "users" SET "customer_account" = false WHERE "role" <> 'customer';

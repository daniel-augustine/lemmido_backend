CREATE TYPE "public"."payment_outcome" AS ENUM('paid', 'returned', 'refund_due');--> statement-breakpoint
CREATE TABLE "payments" (
	"payment_id" varchar(100) PRIMARY KEY NOT NULL,
	"booking_id" varchar(20) NOT NULL,
	"provider" varchar(20) NOT NULL,
	"order_id" varchar(100),
	"amount" integer NOT NULL,
	"currency" char(3) NOT NULL,
	"method" varchar(30),
	"outcome" "payment_outcome" NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_bookings_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("booking_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_booking_id_idx" ON "payments" USING btree ("booking_id");
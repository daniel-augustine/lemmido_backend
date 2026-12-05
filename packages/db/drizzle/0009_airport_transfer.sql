CREATE TYPE "public"."airport" AS ENUM('cok', 'trv');--> statement-breakpoint
CREATE TYPE "public"."airport_direction" AS ENUM('to_airport', 'from_airport');--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "airport" "airport";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "airport_direction" "airport_direction";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "linked_booking_id" varchar(20);--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_linked_booking_id_bookings_booking_id_fk" FOREIGN KEY ("linked_booking_id") REFERENCES "public"."bookings"("booking_id") ON DELETE no action ON UPDATE no action;
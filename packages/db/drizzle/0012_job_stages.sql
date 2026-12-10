CREATE TABLE "job_events" (
	"event_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" varchar(20) NOT NULL,
	"stage" varchar(30) NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"helper_id" text
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "job_stage" varchar(30);--> statement-breakpoint
ALTER TABLE "job_events" ADD CONSTRAINT "job_events_booking_id_bookings_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("booking_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_events" ADD CONSTRAINT "job_events_helper_id_users_id_fk" FOREIGN KEY ("helper_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_events_booking_idx" ON "job_events" USING btree ("booking_id","at");
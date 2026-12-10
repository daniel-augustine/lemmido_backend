import { index, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { bookings } from "./bookings.ts";
import { users } from "./users.ts";

// Each step a helper marks on a job (bookings.job_stage), with when they marked it:
// the timeline the customer and admins see. Steps only go forward, so a booking
// has at most one row per stage.
export const jobEvents = pgTable(
  "job_events",
  {
    eventId: uuid("event_id").primaryKey().defaultRandom(),
    bookingId: varchar("booking_id", { length: 20 })
      .notNull()
      .references(() => bookings.bookingId, { onDelete: "cascade" }),
    stage: varchar("stage", { length: 30 }).notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    // Who marked it. Kept as null if that helper's account is deleted later.
    helperId: text("helper_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("job_events_booking_idx").on(t.bookingId, t.at)],
);

export type JobEvent = typeof jobEvents.$inferSelect;

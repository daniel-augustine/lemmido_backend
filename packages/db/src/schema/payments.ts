import { char, index, integer, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { bookings } from "./bookings.ts";
import { paymentOutcome } from "./enums.ts";

// Every payment a customer made for a booking, including ones that weren't used.
// bookings.payment_ref is the one that paid for it.
export const payments = pgTable(
  "payments",
  {
    // The provider's own id for the payment
    paymentId: varchar("payment_id", { length: 100 }).primaryKey(),
    bookingId: varchar("booking_id", { length: 20 })
      .notNull()
      .references(() => bookings.bookingId),
    provider: varchar("provider", { length: 20 }).notNull(),
    orderId: varchar("order_id", { length: 100 }),
    // What the customer was charged, in minor units (paise, pence, cents)
    amount: integer("amount").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    // How they paid, as the provider calls it: card, upi, netbanking…
    method: varchar("method", { length: 30 }),
    outcome: paymentOutcome("outcome").notNull(),
    // Why it wasn't used for the booking
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("payments_booking_id_idx").on(t.bookingId)],
);

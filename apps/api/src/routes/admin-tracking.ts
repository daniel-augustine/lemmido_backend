import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { bookings, db } from "@lemmido/db";
import { signedInUserId, trackingToken, userIsAdmin } from "../auth.ts";

// Statuses where a booking won't go ahead, so there's nothing to track
const CLOSED_STATUSES = ["denied", "declined", "expired", "cancelled"];

export const adminTrackingRoutes = new Hono();

// GET /admin/tracking/:bookingId → { tracking: { token } | null }   (admins only)
// A token for the realtime service (apps/realtime) to watch the live location of the
// booking's helper, the same kind the customer gets with GET /bookings/mine/:id.
// Null when no helper is assigned or the job is over. Kept apart from the admin routes
// in admin.ts, which this doesn't change.
adminTrackingRoutes.get("/:bookingId", async (c) => {
  const userId = await signedInUserId(c);
  if (!userId) return c.json({ error: { code: "UNAUTHENTICATED", message: "Please sign in" } }, 401);
  if (!(await userIsAdmin(userId))) return c.json({ error: { code: "FORBIDDEN", message: "Only an admin can do that" } }, 403);

  const [booking] = await db
    .select({
      bookingId: bookings.bookingId,
      helperId: bookings.helperId,
      approvalStatus: bookings.approvalStatus,
      jobStatus: bookings.jobStatus,
    })
    .from(bookings)
    .where(eq(bookings.bookingId, c.req.param("bookingId")))
    .limit(1);
  if (!booking) return c.json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found" } }, 404);

  const trackable =
    booking.helperId !== null && booking.jobStatus !== "completed" && !CLOSED_STATUSES.includes(booking.approvalStatus);
  return c.json({
    tracking: trackable ? { token: await trackingToken(userId, booking.helperId!, booking.bookingId) } : null,
  });
});

import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { bookings, db } from "@lemmido/db";
import { NOT_A_CUSTOMER, signedInUserId, userIsCustomer } from "../auth.ts";
import {
  checkoutSignatureValid,
  createOrder,
  fetchPayment,
  RazorpayError,
  razorpayConfigured,
  razorpayKeyId,
  webhookSignatureValid,
} from "../razorpay.ts";
import { bookingIdOf, preparePayment, settlePayment } from "../settle-payment.ts";

export const paymentRoutes = new Hono();

async function ownsBooking(userId: string, bookingId: string) {
  const [row] = await db
    .select({ bookingId: bookings.bookingId })
    .from(bookings)
    .where(and(eq(bookings.bookingId, bookingId), eq(bookings.userId, userId)));
  return row !== undefined;
}

// POST /payments/orders  { bookingId }   (signed in)
// → { keyId, orderId, amount, currency }: what the browser opens Razorpay's checkout with.
// 409 when the booking can't be paid (any more).
paymentRoutes.post("/orders", async (c) => {
  const userId = await signedInUserId(c);
  if (!userId) return c.json({ error: "Please sign in to pay" }, 401);
  if (!(await userIsCustomer(userId))) return c.json(NOT_A_CUSTOMER, 403);
  if (!razorpayConfigured()) return c.json({ error: "Online payment isn't available yet. Please contact us." }, 503);

  const { bookingId } = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (typeof bookingId !== "string" || !(await ownsBooking(userId, bookingId))) {
    return c.json({ error: "Booking not found" }, 404);
  }
  const result = await preparePayment(bookingId);
  if ("error" in result) return c.json({ error: result.error }, 409);

  try {
    const order = await createOrder({ bookingId, ...result });
    return c.json({ keyId: razorpayKeyId(), orderId: order.id, amount: order.amount, currency: order.currency });
  } catch (error) {
    console.error("Couldn't create the payment order:", error);
    if (error instanceof RazorpayError && error.permanent) {
      return c.json({ error: "This booking can't be paid online right now. Please contact us." }, 503);
    }
    return c.json({ error: "Couldn't start the payment. Please try again." }, 502);
  }
});

// POST /payments/confirm  { bookingId, orderId, paymentId, signature }   (signed in)
// → { confirmed: true } once the booking is confirmed. Called by the browser after paying.
// 409: it can't be confirmed and the money is returned. 202: not known yet, the webhook will settle it.
paymentRoutes.post("/confirm", async (c) => {
  const userId = await signedInUserId(c);
  if (!userId) return c.json({ error: "Please sign in to pay" }, 401);
  if (!(await userIsCustomer(userId))) return c.json(NOT_A_CUSTOMER, 403);

  const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const { bookingId, orderId, paymentId, signature } = body;
  if (
    typeof bookingId !== "string" ||
    typeof orderId !== "string" ||
    typeof paymentId !== "string" ||
    typeof signature !== "string"
  ) {
    return c.json({ error: "bookingId, orderId, paymentId and signature are required" }, 400);
  }
  if (!checkoutSignatureValid(orderId, paymentId, signature)) return c.json({ error: "Invalid payment" }, 400);
  if (!(await ownsBooking(userId, bookingId))) return c.json({ error: "Booking not found" }, 404);

  try {
    const payment = await fetchPayment(paymentId);
    // The payment has to be for this booking, not another (cheaper) one
    if (payment.order_id !== orderId || (await bookingIdOf(payment)) !== bookingId) {
      return c.json({ error: "Invalid payment" }, 400);
    }
    const { error } = await settlePayment(bookingId, payment);
    if (error) return c.json({ error }, 409);
    return c.json({ confirmed: true });
  } catch (error) {
    console.error(`Couldn't confirm payment ${paymentId} yet:`, error);
    return c.json({ confirmed: false }, 202);
  }
});

// POST /payments/webhook   (called by Razorpay: payment.authorized and payment.captured)
// Settles payments whose browser closed before /confirm. An error status makes Razorpay retry.
paymentRoutes.post("/webhook", async (c) => {
  const rawBody = await c.req.text();
  if (!webhookSignatureValid(rawBody, c.req.header("x-razorpay-signature") ?? "")) {
    return c.json({ error: "Invalid signature" }, 400);
  }
  const event = JSON.parse(rawBody) as { event: string; payload?: { payment?: { entity?: { id: string } } } };
  const paymentId = event.payload?.payment?.entity?.id;
  if (!paymentId || !["payment.authorized", "payment.captured"].includes(event.event)) return c.json({ ok: true });

  // Events can arrive late or out of order, so ask for the payment as it is now
  const payment = await fetchPayment(paymentId);
  const bookingId = await bookingIdOf(payment);
  if (bookingId) {
    const { error } = await settlePayment(bookingId, payment);
    if (error) console.warn(`Payment ${paymentId} for ${bookingId} not used: ${error}`);
  }
  return c.json({ ok: true });
});

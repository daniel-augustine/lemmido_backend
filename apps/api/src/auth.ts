import type { Context } from "hono";
import { jwtVerify, SignJWT } from "jose";
import { eq } from "drizzle-orm";
import { db, users } from "@lemmido/db";

// The web app signs a short-lived token for the signed-in user (lemmido_frontend
// src/app/api/rt-token) with the same JWT_SECRET; its subject is their users.id.
function secret() {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error("JWT_SECRET must be set in .env");
  return new TextEncoder().encode(value);
}

// The subject from a valid `Authorization: Bearer <token>` header, or null
async function signedInSubject(c: Context): Promise<string | null> {
  const token = c.req.header("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

// The signed-in user's id from the `Authorization: Bearer <token>` header,
// or null when there's no valid token
export async function signedInUserId(c: Context): Promise<string | null> {
  return signedInSubject(c);
}

// The signed-in admin's id, or null. Unlike signedInUserId this also checks the
// user's role, so admin routes can trust the caller is actually an admin.
export async function signedInAdminId(c: Context): Promise<string | null> {
  const userId = await signedInSubject(c);
  return userId && (await userIsAdmin(userId)) ? userId : null;
}

// Whether this user has `role` and isn't deactivated. The token only carries the
// user id, so the role comes from the database (and a role change applies immediately).
async function userHasRole(userId: string, role: "admin" | "employee"): Promise<boolean> {
  const [user] = await db
    .select({ role: users.role, deactivatedAt: users.deactivatedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user?.role === role && user.deactivatedAt === null;
}

// Whether this user is an active admin
export function userIsAdmin(userId: string): Promise<boolean> {
  return userHasRole(userId, "admin");
}

// Whether this user is an active helper (role employee)
export function userIsHelper(userId: string): Promise<boolean> {
  return userHasRole(userId, "employee");
}

// Whether this user may book and pay as a customer: customers, and helpers who have
// added a customer account by signing up. Admins and helper-only accounts can't.
export async function userIsCustomer(userId: string): Promise<boolean> {
  const [user] = await db
    .select({ role: users.role, customerAccount: users.customerAccount })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user?.role !== "admin" && user?.customerAccount === true;
}

// The 403 body for a signed-in user without a customer account
export const NOT_A_CUSTOMER = {
  error: "This is a helper account. Sign up with your helper username, email and password to book as a customer.",
  code: "NOT_A_CUSTOMER",
};

// How long a tracking token works: long enough to keep watching through a job
const TRACKING_TOKEN_TTL = "12h";

// A token for the realtime service (apps/realtime) that lets `customerId` (the customer,
// or an admin keeping an eye on the job)
// watch the live location of `helperId`, the helper on booking `bookingId`
export function trackingToken(customerId: string, helperId: string, bookingId: string) {
  return new SignJWT({ watch: helperId, booking: bookingId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(customerId)
    .setIssuedAt()
    .setExpirationTime(TRACKING_TOKEN_TTL)
    .sign(secret());
}

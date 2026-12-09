import { Hono } from "hono";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import { bookings, bookingsAreOpen, db, helperProfiles, services, users } from "@lemmido/db";
import { signedInUserId, userIsHelper } from "../auth.ts";
import { ageFrom } from "./admin-helpers.ts";

type Variables = { helperId: string };

// Extra time is billed in half hours, rounded up (datamodel.md, "Extra bill for overruns")
const HALF_HOUR_MS = 30 * 60 * 1000;

export const helperRoutes = new Hono<{ Variables: Variables }>();

// The same error shape as the admin routes
function helperError(code: string, message: string) {
  return { error: { code, message } };
}

// Every helper route requires a signed-in, active helper (role employee). Helpers
// only ever see and change the bookings assigned to them.
helperRoutes.use(async (c, next) => {
  const userId = await signedInUserId(c);
  if (!userId) return c.json(helperError("UNAUTHENTICATED", "Please sign in"), 401);
  if (!(await userIsHelper(userId))) return c.json(helperError("FORBIDDEN", "Only a helper can do that"), 403);
  c.set("helperId", userId);
  await next();
});

helperRoutes.onError((error, c) => {
  console.error(`${c.req.method} ${c.req.path} failed:`, error);
  return c.json(helperError("INTERNAL", "Something went wrong"), 500);
});

// What a helper needs to do the job, including how to reach the customer
const jobColumns = {
  bookingId: bookings.bookingId,
  serviceType: services.serviceType,
  companionPurpose: bookings.companionPurpose,
  vehicleSource: bookings.vehicleSource,
  airport: bookings.airport,
  airportDirection: bookings.airportDirection,
  description: bookings.description,
  pickup: bookings.pickup,
  destination: bookings.destination,
  dateTime: bookings.dateTime,
  jobStartsAt: bookings.jobStartsAt,
  endsAt: bookings.endsAt,
  plannedEndsAt: bookings.plannedEndsAt,
  expectedEndAt: bookings.expectedEndAt,
  completedAt: bookings.completedAt,
  serviceHrs: bookings.serviceHrs,
  approvalStatus: bookings.approvalStatus,
  jobStatus: bookings.jobStatus,
  customerName: users.name,
  customerPhone: users.phoneNumber,
};

// My open bookings, optionally narrowed by `extra`
function jobsQuery(helperId: string, extra?: SQL) {
  return db
    .select(jobColumns)
    .from(bookings)
    .innerJoin(services, eq(services.serviceId, bookings.serviceId))
    .leftJoin(users, eq(users.id, bookings.userId))
    .where(and(eq(bookings.helperId, helperId), inArray(bookings.approvalStatus, [...bookingsAreOpen]), extra));
}

// GET /helper/profile → my profile, as the admin entered it (empty fields when
// they haven't yet)
helperRoutes.get("/profile", async (c) => {
  const [row] = await db
    .select({
      name: users.name,
      email: users.email,
      phoneNumber: users.phoneNumber,
      image: users.image,
      title: helperProfiles.title,
      dateOfBirth: helperProfiles.dateOfBirth,
      experienceYears: helperProfiles.experienceYears,
      location: helperProfiles.location,
      about: helperProfiles.about,
      skills: helperProfiles.skills,
      languages: helperProfiles.languages,
      idVerified: helperProfiles.idVerified,
      policeVerified: helperProfiles.policeVerified,
    })
    .from(users)
    .leftJoin(helperProfiles, eq(helperProfiles.userId, users.id))
    .where(eq(users.id, c.get("helperId")))
    .limit(1);
  if (!row) return c.json(helperError("NOT_FOUND", "Profile not found"), 404);
  const { dateOfBirth, ...profile } = row;
  return c.json({
    profile: {
      ...profile,
      title: profile.title ?? "Professional Helper",
      skills: profile.skills ?? [],
      languages: profile.languages ?? [],
      idVerified: profile.idVerified ?? false,
      policeVerified: profile.policeVerified ?? false,
      age: ageFrom(dateOfBirth),
    },
  });
});

// GET /helper/jobs → the open bookings assigned to me, soonest first. Completed
// jobs are included so the app can show today's finished ones.
helperRoutes.get("/jobs", async (c) => {
  const jobs = await jobsQuery(c.get("helperId")).orderBy(asc(bookings.jobStartsAt));
  return c.json({ jobs });
});

// GET /helper/jobs/:id → one of my jobs
helperRoutes.get("/jobs/:id", async (c) => {
  const [job] = await jobsQuery(c.get("helperId"), eq(bookings.bookingId, c.req.param("id"))).limit(1);
  if (!job) return c.json(helperError("JOB_NOT_FOUND", "Job not found"), 404);
  return c.json({ job });
});

// POST /helper/jobs/:id/start → scheduled ──start──▶ in_progress.
// Only a confirmed (paid) booking can be started.
helperRoutes.post("/jobs/:id/start", async (c) => {
  const [job] = await db
    .update(bookings)
    .set({ jobStatus: "in_progress", updatedAt: new Date() })
    .where(
      and(
        eq(bookings.bookingId, c.req.param("id")),
        eq(bookings.helperId, c.get("helperId")),
        eq(bookings.approvalStatus, "confirmed"),
        eq(bookings.jobStatus, "scheduled"),
      ),
    )
    .returning({ bookingId: bookings.bookingId, jobStatus: bookings.jobStatus });
  if (!job) return c.json(helperError("CANNOT_START", "This job can't be started (not yours, not confirmed, or already started)"), 409);
  return c.json({ job });
});

// POST /helper/jobs/:id/complete → in_progress | running_over ──finish──▶ completed.
// Sets completed_at and works out the extra bill: completed_at − planned_ends_at,
// rounded up to the next half hour, × overrun_rate.
helperRoutes.post("/jobs/:id/complete", async (c) => {
  const helperId = c.get("helperId");
  const bookingId = c.req.param("id");

  const result = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select({ jobStatus: bookings.jobStatus, plannedEndsAt: bookings.plannedEndsAt, overrunRate: bookings.overrunRate })
      .from(bookings)
      .where(and(eq(bookings.bookingId, bookingId), eq(bookings.helperId, helperId), eq(bookings.approvalStatus, "confirmed")))
      .for("update")
      .limit(1);
    if (!booking || !["in_progress", "running_over"].includes(booking.jobStatus)) return null;

    const completedAt = new Date();
    const overMs = completedAt.getTime() - booking.plannedEndsAt.getTime();
    const overrunHrs = overMs > 0 ? Math.ceil(overMs / HALF_HOUR_MS) / 2 : 0;
    const billed = overrunHrs > 0 && booking.overrunRate > 0;

    const [job] = await tx
      .update(bookings)
      .set({
        jobStatus: "completed",
        completedAt,
        updatedAt: completedAt,
        ...(billed
          ? {
              overrunHrs: overrunHrs.toFixed(1),
              overrunAmount: Math.round(overrunHrs * booking.overrunRate),
              overrunStatus: "due" as const,
            }
          : {}),
      })
      .where(eq(bookings.bookingId, bookingId))
      .returning({
        bookingId: bookings.bookingId,
        jobStatus: bookings.jobStatus,
        completedAt: bookings.completedAt,
        overrunHrs: bookings.overrunHrs,
        overrunAmount: bookings.overrunAmount,
        overrunStatus: bookings.overrunStatus,
      });
    return job;
  });

  if (!result) return c.json(helperError("CANNOT_COMPLETE", "This job can't be completed (not yours, or not started)"), 409);
  return c.json({ job: result });
});

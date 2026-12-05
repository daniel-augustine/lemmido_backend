import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "./client.ts";
import { adminAlerts, bookings, services, users } from "./schema/index.ts";

// Example rows from datamodel.md, plus a few users so the
// availability queries have helpers to work with. Safe to re-run.
async function seed() {
  await db
    .insert(services)
    .values([
      {
        serviceId: "ser_01",
        serviceType: "driver",
        serviceHrs: "2.0",
        description: "Two-way drive to a location",
        autoPriced: true,
      },
      {
        serviceId: "ser_03",
        serviceType: "companion",
        description: "Companion",
        autoPriced: true,
      },
      {
        serviceId: "ser_04",
        serviceType: "property",
        description: "Property management",
        autoPriced: false,
      },
      {
        serviceId: "ser_05",
        serviceType: "airport_transfer",
        description: "Airport transfer in a Lemmido vehicle (Cochin or Thiruvananthapuram)",
        autoPriced: true,
      },
    ])
    // Re-running keeps whether each service is auto-priced in line with this file, so a
    // service seeded before it was switched to auto-pricing doesn't stay admin-priced
    .onConflictDoUpdate({ target: services.serviceId, set: { autoPriced: sql`excluded.auto_priced` } });

  // Driver, companion and airport transfer rates come from config/service-rates.json (pnpm db:sync-rates)

  await db
    .insert(users)
    .values([
      { id: "11111111-1111-4111-8111-111111111111", role: "customer", name: "Anu Thomas", email: "anu@example.com", phoneNumber: "+919000000001" },
      { id: "22222222-2222-4222-8222-222222222222", role: "customer", name: "Binu George", email: "binu@example.com", phoneNumber: "+919000000002" },
      { id: "33333333-3333-4333-8333-333333333333", role: "admin", name: "Admin", email: "admin@example.com", phoneNumber: "+919000000003" },
      { id: "44444444-4444-4444-8444-444444444444", role: "employee", name: "Helper One", email: "helper1@example.com", phoneNumber: "+919000000004" },
      { id: "55555555-5555-4555-8555-555555555555", role: "employee", name: "Helper Two", email: "helper2@example.com", phoneNumber: "+919000000005" },
      { id: "66666666-6666-4666-8666-666666666666", role: "employee", name: "Helper Three", email: "helper3@example.com", phoneNumber: "+919000000006" },
      { id: "77777777-7777-4777-8777-777777777777", role: "employee", name: "Helper Four", email: "helper4@example.com", phoneNumber: "+919000000007" },
      { id: "88888888-8888-4888-8888-888888888888", role: "employee", name: "Helper Five", email: "helper5@example.com", phoneNumber: "+919000000008" },
    ])
    .onConflictDoNothing();

  // A few bookings covering every admin dashboard section, plus alerts for the
  // header bell and the resolved-alert history. Safe to re-run.
  await db
    .insert(bookings)
    .values([
      {
        bookingId: "bk_run",
        userId: "11111111-1111-4111-8111-111111111111",
        serviceId: "ser_01",
        vehicleSource: "ours",
        pickup: "Fort Kochi",
        destination: "Kochi Airport",
        dateTime: new Date("2026-11-28T08:00:00.000Z"),
        serviceHrs: "2.0",
        jobStartsAt: new Date("2026-11-28T07:30:00.000Z"),
        endsAt: new Date("2026-11-28T12:00:00.000Z"),
        effortHrs: "4.5",
        blockedUntil: new Date("2026-11-28T12:00:00.000Z"),
        jobStatus: "running_over",
        expectedEndAt: new Date("2026-11-28T12:00:00.000Z"),
        plannedEndsAt: new Date("2026-11-28T10:30:00.000Z"),
        overrunRate: 100,
        overrunStatus: "none",
        approvalStatus: "confirmed",
        approvalMode: "auto",
        quoteAmount: 40000,
        currency: "INR",
        confirmBy: new Date("2026-11-26T08:00:00.000Z"),
        payBy: new Date("2026-11-26T08:00:00.000Z"),
        paymentStatus: "paid",
        helperId: "44444444-4444-4444-8444-444444444444",
        helperSource: "auto",
      },
      {
        bookingId: "bk_next",
        userId: "22222222-2222-4222-8222-222222222222",
        serviceId: "ser_01",
        vehicleSource: "ours",
        pickup: "Ernakulam",
        destination: "Kottayam",
        dateTime: new Date("2026-11-28T12:00:00.000Z"),
        serviceHrs: "1.0",
        jobStartsAt: new Date("2026-11-28T11:30:00.000Z"),
        endsAt: new Date("2026-11-28T14:30:00.000Z"),
        effortHrs: "3.0",
        blockedUntil: new Date("2026-11-28T14:30:00.000Z"),
        jobStatus: "scheduled",
        plannedEndsAt: new Date("2026-11-28T14:30:00.000Z"),
        overrunRate: 100,
        overrunStatus: "none",
        approvalStatus: "confirmed",
        approvalMode: "auto",
        quoteAmount: 30000,
        currency: "INR",
        confirmBy: new Date("2026-11-26T12:00:00.000Z"),
        payBy: new Date("2026-11-26T12:00:00.000Z"),
        paymentStatus: "paid",
        helperId: "44444444-4444-4444-8444-444444444444",
        helperSource: "auto",
      },
      {
        bookingId: "bk_pending",
        userId: "11111111-1111-4111-8111-111111111111",
        serviceId: "ser_01",
        vehicleSource: "customer",
        pickup: "Thiruvalla",
        destination: "Ernakulam",
        dateTime: new Date("2026-12-02T10:00:00.000Z"),
        serviceHrs: "2.0",
        jobStartsAt: new Date("2026-12-02T09:30:00.000Z"),
        endsAt: new Date("2026-12-02T12:30:00.000Z"),
        effortHrs: "3.0",
        blockedUntil: new Date("2026-12-02T12:30:00.000Z"),
        jobStatus: "scheduled",
        plannedEndsAt: new Date("2026-12-02T12:30:00.000Z"),
        overrunRate: 100,
        overrunStatus: "none",
        approvalStatus: "pending_approval",
        approvalMode: "admin",
        currency: "INR",
        confirmBy: new Date("2026-11-30T10:00:00.000Z"),
        paymentStatus: "unpaid",
      },
      {
        bookingId: "bk_cancel",
        userId: "22222222-2222-4222-8222-222222222222",
        serviceId: "ser_01",
        vehicleSource: "ours",
        pickup: "Kottayam",
        destination: "Thiruvalla",
        dateTime: new Date("2026-11-27T09:00:00.000Z"),
        serviceHrs: "1.0",
        jobStartsAt: new Date("2026-11-27T08:30:00.000Z"),
        endsAt: new Date("2026-11-27T10:30:00.000Z"),
        effortHrs: "2.0",
        blockedUntil: new Date("2026-11-27T10:30:00.000Z"),
        jobStatus: "scheduled",
        plannedEndsAt: new Date("2026-11-27T10:30:00.000Z"),
        overrunRate: 100,
        overrunStatus: "none",
        approvalStatus: "cancelled",
        approvalMode: "auto",
        quoteAmount: 20000,
        currency: "INR",
        confirmBy: new Date("2026-11-25T09:00:00.000Z"),
        payBy: new Date("2026-11-25T09:00:00.000Z"),
        paymentStatus: "paid",
        helperId: "55555555-5555-4555-8555-555555555555",
        helperSource: "auto",
        cancelledAt: new Date("2026-11-26T12:00:00.000Z"),
        cancelledBy: "33333333-3333-4333-8333-333333333333",
        cancellationReason: "Customer asked to cancel",
      },
      {
        bookingId: "bk_extra",
        userId: "11111111-1111-4111-8111-111111111111",
        serviceId: "ser_01",
        vehicleSource: "ours",
        pickup: "Alappuzha",
        destination: "Kochi",
        dateTime: new Date("2026-11-25T14:00:00.000Z"),
        serviceHrs: "2.0",
        jobStartsAt: new Date("2026-11-25T13:30:00.000Z"),
        endsAt: new Date("2026-11-25T16:30:00.000Z"),
        effortHrs: "3.0",
        blockedUntil: new Date("2026-11-25T16:30:00.000Z"),
        jobStatus: "completed",
        completedAt: new Date("2026-11-25T16:30:00.000Z"),
        plannedEndsAt: new Date("2026-11-25T15:30:00.000Z"),
        overrunRate: 100,
        overrunHrs: "1.0",
        overrunAmount: 10000,
        overrunStatus: "due",
        approvalStatus: "confirmed",
        approvalMode: "auto",
        quoteAmount: 30000,
        currency: "INR",
        confirmBy: new Date("2026-11-23T14:00:00.000Z"),
        payBy: new Date("2026-11-23T14:00:00.000Z"),
        paymentStatus: "paid",
        helperId: "55555555-5555-4555-8555-555555555555",
        helperSource: "auto",
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(adminAlerts)
    .values([
      // Open alerts for the header bell: next_at_risk is pinned first by the
      // /admin/alerts query, even though break_due has a newer created_at.
      {
        alertId: "00000000-0000-4000-8000-000000000001",
        kind: "next_at_risk",
        bookingId: "bk_run",
        nextBookingId: "bk_next",
        helperId: "44444444-4444-4444-8444-444444444444",
        message: "Helper One won't be free for bk_next at 12:00. Change the helper or cancel the appointment.",
        createdAt: new Date("2026-11-28T11:00:00.000Z"),
      },
      {
        alertId: "00000000-0000-4000-8000-000000000002",
        kind: "break_due",
        bookingId: "bk_run",
        helperId: "44444444-4444-4444-8444-444444444444",
        message: "Helper One will pass 9 hours on bk_run. They need an 8-hour break until 20:00.",
        createdAt: new Date("2026-11-28T11:30:00.000Z"),
      },
      {
        alertId: "00000000-0000-4000-8000-000000000003",
        kind: "running_over",
        bookingId: "bk_run",
        helperId: "44444444-4444-4444-8444-444444444444",
        message: "Helper One is running over on bk_run. Now expected back at base at 12:00.",
        createdAt: new Date("2026-11-28T10:30:00.000Z"),
      },
      // Resolved history under bk_run for /admin/bookings/bk_run/alerts
      {
        alertId: "00000000-0000-4000-8000-000000000004",
        kind: "running_over",
        bookingId: "bk_run",
        helperId: "44444444-4444-4444-8444-444444444444",
        message: "Earlier running-over alert for bk_run.",
        createdAt: new Date("2026-11-28T09:00:00.000Z"),
        resolvedAt: new Date("2026-11-28T09:30:00.000Z"),
        resolvedBy: "33333333-3333-4333-8333-333333333333",
        resolution: "new_helper",
      },
    ])
    .onConflictDoNothing();

  console.log("Seed complete");
}

seed().catch((err) => {
  console.error("Seed failed", err);
  process.exit(1);
});

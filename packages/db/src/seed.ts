import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "./client.ts";
import { bookings, services, users } from "./schema/index.ts";

// Example rows from datamodel.md, plus a few users. No helpers: add real ones
// from the admin portal. Safe to re-run.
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
    ])
    .onConflictDoNothing();

  // A booking waiting for admin approval. Safe to re-run.
  await db
    .insert(bookings)
    .values([
      {
        bookingId: "bk_pending",
        userId: "11111111-1111-4111-8111-111111111111",
        serviceId: "ser_01",
        vehicleSource: "customer",
        pickup: "Thiruvalla",
        destination: "Ernakulam",
        distanceKm: "74.60",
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
    ])
    .onConflictDoUpdate({ target: bookings.bookingId, set: { distanceKm: sql`excluded.distance_km` } });

  console.log("Seed complete");
}

seed().catch((err) => {
  console.error("Seed failed", err);
  process.exit(1);
});

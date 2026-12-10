import { eq } from "drizzle-orm";
import { db, jobEvents } from "@lemmido/db";

// The steps a helper marks during a job, per service (bookings.job_stage, job_events).
// The API sends each booking's list, so the apps never keep their own copy.
//
// The first step starts the job (job_status scheduled → in_progress) and the last,
// "completed", finishes it: back at base, which works out any extra bill. The
// steps in between only tell the customer and admins where the job is up to.
// Running over (job_status running_over) is separate: it's about time, not place,
// and can happen at any step.

export type Stage =
  | "on_the_way" // left base, heading to the customer (or the property)
  | "arrived" // at the pickup, the customer's home, the airport or the property
  | "picked_up" // set off with the customer
  | "at_destination" // reached where they're going (driver waits, companion stays)
  | "heading_back" // set off back with the customer
  | "dropped_off" // customer delivered: home, at the airport or at the destination
  | "work_started" // property: work under way
  | "work_done" // property: work finished
  | "completed"; // back at base: the job is over

// `label`: what the customer and admins see once the step is reached.
// `action`: the helper's button for marking it.
export type StageInfo = { key: Stage; label: string; action: string };

export type StageContext = {
  serviceType: string;
  companionPurpose?: string | null;
  airportDirection?: string | null;
};

const COMPLETED: StageInfo = { key: "completed", label: "Completed", action: "Back at base, finish job" };

// Where a companion takes the customer, for "At the hospital" and the like
const VENUE: Record<string, string> = { hospital: "the hospital", bank: "the bank", office: "the office" };

export function stagesFor({ serviceType, companionPurpose, airportDirection }: StageContext): StageInfo[] {
  switch (serviceType) {
    case "driver":
      return [
        { key: "on_the_way", label: "Driver is on the way", action: "Leave for pickup" },
        { key: "arrived", label: "Driver has arrived", action: "Arrived at pickup" },
        { key: "picked_up", label: "Trip started", action: "Start trip" },
        { key: "at_destination", label: "Reached the destination", action: "Reached destination" },
        { key: "heading_back", label: "Heading back", action: "Start return trip" },
        { key: "dropped_off", label: "Dropped back", action: "Dropped off customer" },
        COMPLETED,
      ];
    case "companion": {
      const venue = VENUE[companionPurpose ?? ""] ?? "the destination";
      return [
        { key: "on_the_way", label: "Companion is on the way", action: "Leave for customer" },
        { key: "arrived", label: "Companion has arrived", action: "Arrived at customer" },
        { key: "picked_up", label: `Travelling to ${venue}`, action: "Set off together" },
        { key: "at_destination", label: `At ${venue}`, action: `Reached ${venue}` },
        { key: "heading_back", label: "Heading home", action: "Set off home" },
        { key: "dropped_off", label: "Home safely", action: "Customer home safely" },
        COMPLETED,
      ];
    }
    case "airport_transfer":
      return airportDirection === "from_airport"
        ? [
            { key: "on_the_way", label: "Driver is on the way to the airport", action: "Leave for airport" },
            { key: "arrived", label: "Driver is waiting at the airport", action: "Arrived at airport" },
            { key: "picked_up", label: "Picked up, on the way", action: "Passenger picked up" },
            { key: "dropped_off", label: "Dropped at the destination", action: "Dropped off passenger" },
            COMPLETED,
          ]
        : [
            { key: "on_the_way", label: "Driver is on the way", action: "Leave for pickup" },
            { key: "arrived", label: "Driver has arrived", action: "Arrived at pickup" },
            { key: "picked_up", label: "On the way to the airport", action: "Passenger picked up" },
            { key: "dropped_off", label: "Dropped at the airport", action: "Dropped at airport" },
            COMPLETED,
          ];
    case "property":
      return [
        { key: "on_the_way", label: "On the way to the property", action: "Leave for property" },
        { key: "arrived", label: "Arrived at the property", action: "Arrived at property" },
        { key: "work_started", label: "Work in progress", action: "Start work" },
        { key: "work_done", label: "Work finished", action: "Work finished" },
        COMPLETED,
      ];
    default:
      return [
        { key: "on_the_way", label: "Helper is on the way", action: "Leave base" },
        { key: "arrived", label: "Helper has arrived", action: "Arrived" },
        COMPLETED,
      ];
  }
}

// What the current step says, for lists and status chips: null before the first
export function stageLabel(context: StageContext, stage: string | null): string | null {
  if (!stage) return null;
  return stagesFor(context).find((s) => s.key === stage)?.label ?? null;
}

// A booking's steps for the customer and admins: each with its label and when it was
// marked (null if it hasn't been, or was skipped), plus the current step's label
export async function jobProgress(bookingId: string, context: StageContext, stage: string | null) {
  const events = await db
    .select({ stage: jobEvents.stage, at: jobEvents.at })
    .from(jobEvents)
    .where(eq(jobEvents.bookingId, bookingId));
  const at = new Map(events.map((e) => [e.stage, e.at]));
  return {
    stageLabel: stageLabel(context, stage),
    stages: stagesFor(context).map(({ key, label }) => ({ key, label, at: at.get(key) ?? null })),
  };
}

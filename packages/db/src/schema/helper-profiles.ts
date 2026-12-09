import { sql } from "drizzle-orm";
import { boolean, check, date, integer, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { users } from "./users.ts";

// What a helper can do, shown on their profile (each has its own icon in the web app)
export const HELPER_SKILLS = ["elderly_care", "driver", "companion", "local_guide"] as const;
export type HelperSkill = (typeof HELPER_SKILLS)[number];

// A helper's profile: what the admin enters when adding them and customers may see.
// One row per helper (users.role = 'employee'); a helper without one has an empty profile.
export const helperProfiles = pgTable(
  "helper_profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    // Their Cognito username, which the admin calls (resend invite) need
    cognitoUsername: varchar("cognito_username", { length: 128 }),
    title: varchar("title", { length: 80 }).notNull().default("Professional Helper"),
    // The age shown is worked out from this, so it stays right
    dateOfBirth: date("date_of_birth"),
    experienceYears: integer("experience_years"),
    location: varchar("location", { length: 120 }),
    about: text("about"),
    skills: text("skills").array().notNull().default(sql`'{}'::text[]`),
    languages: text("languages").array().notNull().default(sql`'{}'::text[]`),
    idVerified: boolean("id_verified").notNull().default(false),
    policeVerified: boolean("police_verified").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [check("helper_profiles_experience", sql`${t.experienceYears} IS NULL OR ${t.experienceYears} BETWEEN 0 AND 80`)],
);

export type HelperProfile = typeof helperProfiles.$inferSelect;

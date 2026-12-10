CREATE TABLE "helper_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"cognito_username" varchar(128),
	"title" varchar(80) DEFAULT 'Professional Helper' NOT NULL,
	"date_of_birth" date,
	"experience_years" integer,
	"location" varchar(120),
	"about" text,
	"skills" text[] DEFAULT '{}'::text[] NOT NULL,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"id_verified" boolean DEFAULT false NOT NULL,
	"police_verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "helper_profiles_experience" CHECK ("helper_profiles"."experience_years" IS NULL OR "helper_profiles"."experience_years" BETWEEN 0 AND 80)
);
--> statement-breakpoint
ALTER TABLE "helper_profiles" ADD CONSTRAINT "helper_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
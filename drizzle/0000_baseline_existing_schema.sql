-- ============================================================================
-- AttendFlow — Baseline Migration (Existing 16-Table PostgreSQL 18.6 Schema)
--
-- Purpose:
--   Establishes a version-controlled baseline representing the existing
--   pre-Phase-4 schema in cloud_sql_development_database.
--
-- Safety against existing databases:
--   - Uses CREATE TABLE IF NOT EXISTS, CREATE [UNIQUE] INDEX IF NOT EXISTS,
--     and pg_constraint guards so existing tables, constraints, and records are
--     never dropped, recreated, or overwritten.
--   - On existing databases, run `npm run db:baseline` (after backup) to
--     record this baseline in `drizzle.__drizzle_migrations` before applying
--     subsequent migrations.
--   - On brand-new empty databases (e.g., staging or fresh production), this
--     baseline initializes the full 16-table schema cleanly.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"avatar_url" text,
	"role" text DEFAULT 'student' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_uid_unique" UNIQUE("uid"),
	CONSTRAINT "profiles_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"description" text,
	"start_date" text NOT NULL,
	"end_date" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "batches_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mentors" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer,
	"mentor_code" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"department" text,
	"specialization" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "mentors_mentor_code_unique" UNIQUE("mentor_code"),
	CONSTRAINT "mentors_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "batch_mentors" (
	"id" serial PRIMARY KEY NOT NULL,
	"batch_id" integer NOT NULL,
	"mentor_id" integer NOT NULL,
	"assigned_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "students" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer,
	"student_code" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"college_name" text,
	"course" text,
	"photo_url" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "students_student_code_unique" UNIQUE("student_code"),
	CONSTRAINT "students_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "batch_students" (
	"id" serial PRIMARY KEY NOT NULL,
	"batch_id" integer NOT NULL,
	"student_id" integer NOT NULL,
	"assigned_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"session_type" text DEFAULT 'Regular Internship Session' NOT NULL,
	"description" text,
	"session_date" text NOT NULL,
	"start_time" text,
	"end_time" text,
	"mode" text DEFAULT 'offline' NOT NULL,
	"location_or_link" text,
	"status" text DEFAULT 'upcoming' NOT NULL,
	"batch_id" integer,
	"mentor_id" integer,
	"created_by_profile_id" integer NOT NULL,
	"is_eligible" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"require_location" boolean DEFAULT false NOT NULL,
	"location_lat" double precision,
	"location_lng" double precision,
	"allowed_radius_meters" integer DEFAULT 150 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "session_participants" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"student_id" integer NOT NULL,
	"assigned_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "attendance_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"student_id" integer NOT NULL,
	"status" text NOT NULL,
	"check_in_time" timestamp,
	"late_minutes" integer DEFAULT 0 NOT NULL,
	"remarks" text,
	"marked_by_profile_id" integer,
	"mark_method" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"check_in_lat" double precision,
	"check_in_lng" double precision,
	"distance_meters" integer
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "qr_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"created_by_profile_id" integer NOT NULL,
	"expires_at" timestamp NOT NULL,
	"is_revoked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "qr_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "leave_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"student_id" integer NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"reason" text NOT NULL,
	"document_name" text,
	"document_mime" text,
	"document_data" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by_profile_id" integer,
	"reviewer_remarks" text,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "attendance_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"attendance_record_id" integer,
	"session_id" integer NOT NULL,
	"student_id" integer NOT NULL,
	"previous_status" text,
	"new_status" text NOT NULL,
	"changed_by_profile_id" integer NOT NULL,
	"reason" text NOT NULL,
	"changed_at" timestamp DEFAULT now() NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipient_profile_id" integer NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"related_entity_type" text,
	"related_entity_id" integer,
	"alert_key" text,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"category" text DEFAULT 'general' NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "system_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text DEFAULT 'default' NOT NULL,
	"low_attendance_threshold" integer DEFAULT 75 NOT NULL,
	"warning_threshold" integer DEFAULT 80 NOT NULL,
	"good_threshold" integer DEFAULT 90 NOT NULL,
	"late_grace_minutes" integer DEFAULT 10 NOT NULL,
	"include_excused_in_denominator" boolean DEFAULT false NOT NULL,
	"include_leave_in_denominator" boolean DEFAULT false NOT NULL,
	"qr_expiry_seconds" integer DEFAULT 45 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "system_settings_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "admin_activity_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_profile_id" integer,
	"actor_name" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" integer,
	"summary" text NOT NULL,
	"metadata" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "security_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"severity" text DEFAULT 'medium' NOT NULL,
	"profile_id" integer,
	"student_id" integer,
	"session_id" integer,
	"details" text NOT NULL,
	"ip_address" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batch_mentors_batch_id_batches_id_fk') THEN
  ALTER TABLE "batch_mentors" ADD CONSTRAINT "batch_mentors_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batch_mentors_mentor_id_mentors_id_fk') THEN
  ALTER TABLE "batch_mentors" ADD CONSTRAINT "batch_mentors_mentor_id_mentors_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "public"."mentors"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mentors_profile_id_profiles_id_fk') THEN
  ALTER TABLE "mentors" ADD CONSTRAINT "mentors_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_records_session_id_sessions_id_fk') THEN
  ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_records_student_id_students_id_fk') THEN
  ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_records_marked_by_profile_id_profiles_id_fk') THEN
  ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_marked_by_profile_id_profiles_id_fk" FOREIGN KEY ("marked_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batch_students_batch_id_batches_id_fk') THEN
  ALTER TABLE "batch_students" ADD CONSTRAINT "batch_students_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batch_students_student_id_students_id_fk') THEN
  ALTER TABLE "batch_students" ADD CONSTRAINT "batch_students_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_recipient_profile_id_profiles_id_fk') THEN
  ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_profile_id_profiles_id_fk" FOREIGN KEY ("recipient_profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_student_id_students_id_fk') THEN
  ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_reviewed_by_profile_id_profiles_id_fk') THEN
  ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_reviewed_by_profile_id_profiles_id_fk" FOREIGN KEY ("reviewed_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'session_participants_session_id_sessions_id_fk') THEN
  ALTER TABLE "session_participants" ADD CONSTRAINT "session_participants_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'session_participants_student_id_students_id_fk') THEN
  ALTER TABLE "session_participants" ADD CONSTRAINT "session_participants_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_batch_id_batches_id_fk') THEN
  ALTER TABLE "sessions" ADD CONSTRAINT "sessions_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_mentor_id_mentors_id_fk') THEN
  ALTER TABLE "sessions" ADD CONSTRAINT "sessions_mentor_id_mentors_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "public"."mentors"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_created_by_profile_id_profiles_id_fk') THEN
  ALTER TABLE "sessions" ADD CONSTRAINT "sessions_created_by_profile_id_profiles_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'students_profile_id_profiles_id_fk') THEN
  ALTER TABLE "students" ADD CONSTRAINT "students_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'qr_tokens_session_id_sessions_id_fk') THEN
  ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'qr_tokens_created_by_profile_id_profiles_id_fk') THEN
  ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_created_by_profile_id_profiles_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_audit_logs_session_id_sessions_id_fk') THEN
  ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_audit_logs_student_id_students_id_fk') THEN
  ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_audit_logs_changed_by_profile_id_profiles_id_fk') THEN
  ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_changed_by_profile_id_profiles_id_fk" FOREIGN KEY ("changed_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname IN ('attendance_audit_logs_attendance_record_id_attendance_records_i', 'attendance_audit_logs_attendance_record_id_attendance_records_id_fk')) THEN
  ALTER TABLE "attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_attendance_record_id_attendance_records_id_fk" FOREIGN KEY ("attendance_record_id") REFERENCES "public"."attendance_records"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_activity_logs_actor_profile_id_profiles_id_fk') THEN
  ALTER TABLE "admin_activity_logs" ADD CONSTRAINT "admin_activity_logs_actor_profile_id_profiles_id_fk" FOREIGN KEY ("actor_profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'security_events_profile_id_profiles_id_fk') THEN
  ALTER TABLE "security_events" ADD CONSTRAINT "security_events_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'security_events_student_id_students_id_fk') THEN
  ALTER TABLE "security_events" ADD CONSTRAINT "security_events_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'security_events_session_id_sessions_id_fk') THEN
  ALTER TABLE "security_events" ADD CONSTRAINT "security_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "batch_mentors_unique_idx" ON "batch_mentors" USING btree ("batch_id","mentor_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_records_unique_idx" ON "attendance_records" USING btree ("session_id","student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attendance_status_idx" ON "attendance_records" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attendance_student_idx" ON "attendance_records" USING btree ("student_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "batch_students_unique_idx" ON "batch_students" USING btree ("batch_id","student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_alert_key_idx" ON "notifications" USING btree ("alert_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_recipient_idx" ON "notifications" USING btree ("recipient_profile_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "leave_requests_status_idx" ON "leave_requests" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "leave_requests_student_idx" ON "leave_requests" USING btree ("student_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "session_participants_unique_idx" ON "session_participants" USING btree ("session_id","student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "profiles_role_idx" ON "profiles" USING btree ("role");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_batch_idx" ON "sessions" USING btree ("batch_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_date_idx" ON "sessions" USING btree ("session_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_mentor_idx" ON "sessions" USING btree ("mentor_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_status_idx" ON "sessions" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "qr_tokens_session_idx" ON "qr_tokens" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_logs_session_idx" ON "attendance_audit_logs" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_logs_student_idx" ON "attendance_audit_logs" USING btree ("student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "admin_activity_created_idx" ON "admin_activity_logs" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "security_events_created_idx" ON "security_events" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "security_events_type_idx" ON "security_events" USING btree ("event_type");

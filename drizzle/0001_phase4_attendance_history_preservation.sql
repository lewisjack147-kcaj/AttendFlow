-- ============================================================================
-- AttendFlow — Migration 0001: Phase 4 Attendance History Preservation
-- STATUS: PENDING (DO NOT APPLY BEFORE VERIFIED DATABASE BACKUP)
--
-- Integrated from docs/migrations/0001_phase4_attendance_history_preservation.sql
-- Verified against live PostgreSQL pg_constraint catalog.
-- ============================================================================

ALTER TABLE "public"."sessions" ADD COLUMN IF NOT EXISTS "archived_at" timestamp;--> statement-breakpoint
ALTER TABLE "public"."sessions" ADD COLUMN IF NOT EXISTS "archived_by_profile_id" integer;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_archived_at_idx" ON "public"."sessions" USING btree ("archived_at");--> statement-breakpoint
UPDATE "public"."sessions" SET "archived_at" = "updated_at" WHERE "status" = 'archived' AND "archived_at" IS NULL;--> statement-breakpoint
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_archived_by_profile_id_profiles_id_fk') THEN
  ALTER TABLE "public"."sessions" ADD CONSTRAINT "sessions_archived_by_profile_id_profiles_id_fk" FOREIGN KEY ("archived_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;
 END IF;
END $$;--> statement-breakpoint
ALTER TABLE "public"."attendance_records" DROP CONSTRAINT IF EXISTS "attendance_records_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "public"."attendance_records" ADD CONSTRAINT "attendance_records_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."attendance_records" DROP CONSTRAINT IF EXISTS "attendance_records_student_id_students_id_fk";--> statement-breakpoint
ALTER TABLE "public"."attendance_records" ADD CONSTRAINT "attendance_records_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."leave_requests" DROP CONSTRAINT IF EXISTS "leave_requests_student_id_students_id_fk";--> statement-breakpoint
ALTER TABLE "public"."leave_requests" ADD CONSTRAINT "leave_requests_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."sessions" DROP CONSTRAINT IF EXISTS "sessions_created_by_profile_id_profiles_id_fk";--> statement-breakpoint
ALTER TABLE "public"."sessions" ADD CONSTRAINT "sessions_created_by_profile_id_profiles_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."qr_tokens" DROP CONSTRAINT IF EXISTS "qr_tokens_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "public"."qr_tokens" ADD CONSTRAINT "qr_tokens_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."qr_tokens" DROP CONSTRAINT IF EXISTS "qr_tokens_created_by_profile_id_profiles_id_fk";--> statement-breakpoint
ALTER TABLE "public"."qr_tokens" ADD CONSTRAINT "qr_tokens_created_by_profile_id_profiles_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."attendance_audit_logs" DROP CONSTRAINT IF EXISTS "attendance_audit_logs_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "public"."attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."attendance_audit_logs" DROP CONSTRAINT IF EXISTS "attendance_audit_logs_student_id_students_id_fk";--> statement-breakpoint
ALTER TABLE "public"."attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."attendance_audit_logs" DROP CONSTRAINT IF EXISTS "attendance_audit_logs_changed_by_profile_id_profiles_id_fk";--> statement-breakpoint
ALTER TABLE "public"."attendance_audit_logs" ADD CONSTRAINT "attendance_audit_logs_changed_by_profile_id_profiles_id_fk" FOREIGN KEY ("changed_by_profile_id") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;
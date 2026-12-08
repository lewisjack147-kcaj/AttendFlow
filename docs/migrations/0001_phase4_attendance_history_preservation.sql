-- ============================================================================
-- AttendFlow — Phase 4 Archive Copy (Integrated into Drizzle Migration 0001)
-- STATUS: INTEGRATED INTO drizzle/0001_phase4_attendance_history_preservation.sql
--         DO NOT RUN THIS FILE SEPARATELY — APPLY VIA `npm run db:migrate`.
--
-- Prerequisites before applying drizzle/0001_phase4_attendance_history_preservation.sql:
--   1. Take and verify an on-demand Cloud SQL backup of the target database.
--   2. On existing databases, register baseline `0000_baseline_existing_schema`
--      using `npm run db:baseline -- --confirm-backup`.
--   3. Apply pending migrations as SQL_ADMIN_USER via `npm run db:migrate`.
-- ============================================================================

BEGIN;

-- 1. Add archival tracking fields to sessions
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS archived_at timestamp without time zone,
  ADD COLUMN IF NOT EXISTS archived_by_profile_id integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'sessions_archived_by_profile_id_profiles_id_fk'
  ) THEN
    ALTER TABLE public.sessions
      ADD CONSTRAINT sessions_archived_by_profile_id_profiles_id_fk
      FOREIGN KEY (archived_by_profile_id)
      REFERENCES public.profiles(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS sessions_archived_at_idx
  ON public.sessions (archived_at);

-- Backfill archived_at for any sessions archived prior to column migration
UPDATE public.sessions
SET archived_at = updated_at
WHERE status = 'archived'
  AND archived_at IS NULL;

-- 2. Harden parent & NOT NULL actor foreign keys from CASCADE/NO ACTION to RESTRICT
--    (Nullable actor columns such as marked_by_profile_id, reviewed_by_profile_id,
--     and archived_by_profile_id remain ON DELETE SET NULL.)

-- sessions.created_by_profile_id -> profiles.id (RESTRICT)
ALTER TABLE public.sessions
  DROP CONSTRAINT IF EXISTS sessions_created_by_profile_id_profiles_id_fk;
ALTER TABLE public.sessions
  ADD CONSTRAINT sessions_created_by_profile_id_profiles_id_fk
  FOREIGN KEY (created_by_profile_id)
  REFERENCES public.profiles(id)
  ON DELETE RESTRICT;

-- attendance_records.session_id -> sessions.id (RESTRICT)
ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS attendance_records_session_id_sessions_id_fk;
ALTER TABLE public.attendance_records
  ADD CONSTRAINT attendance_records_session_id_sessions_id_fk
  FOREIGN KEY (session_id)
  REFERENCES public.sessions(id)
  ON DELETE RESTRICT;

-- attendance_records.student_id -> students.id (RESTRICT)
ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS attendance_records_student_id_students_id_fk;
ALTER TABLE public.attendance_records
  ADD CONSTRAINT attendance_records_student_id_students_id_fk
  FOREIGN KEY (student_id)
  REFERENCES public.students(id)
  ON DELETE RESTRICT;

-- attendance_audit_logs.session_id -> sessions.id (RESTRICT)
ALTER TABLE public.attendance_audit_logs
  DROP CONSTRAINT IF EXISTS attendance_audit_logs_session_id_sessions_id_fk;
ALTER TABLE public.attendance_audit_logs
  ADD CONSTRAINT attendance_audit_logs_session_id_sessions_id_fk
  FOREIGN KEY (session_id)
  REFERENCES public.sessions(id)
  ON DELETE RESTRICT;

-- attendance_audit_logs.student_id -> students.id (RESTRICT)
ALTER TABLE public.attendance_audit_logs
  DROP CONSTRAINT IF EXISTS attendance_audit_logs_student_id_students_id_fk;
ALTER TABLE public.attendance_audit_logs
  ADD CONSTRAINT attendance_audit_logs_student_id_students_id_fk
  FOREIGN KEY (student_id)
  REFERENCES public.students(id)
  ON DELETE RESTRICT;

-- attendance_audit_logs.changed_by_profile_id -> profiles.id (RESTRICT; NOT NULL)
ALTER TABLE public.attendance_audit_logs
  DROP CONSTRAINT IF EXISTS attendance_audit_logs_changed_by_profile_id_profiles_id_fk;
ALTER TABLE public.attendance_audit_logs
  ADD CONSTRAINT attendance_audit_logs_changed_by_profile_id_profiles_id_fk
  FOREIGN KEY (changed_by_profile_id)
  REFERENCES public.profiles(id)
  ON DELETE RESTRICT;

-- qr_tokens.session_id -> sessions.id (RESTRICT)
ALTER TABLE public.qr_tokens
  DROP CONSTRAINT IF EXISTS qr_tokens_session_id_sessions_id_fk;
ALTER TABLE public.qr_tokens
  ADD CONSTRAINT qr_tokens_session_id_sessions_id_fk
  FOREIGN KEY (session_id)
  REFERENCES public.sessions(id)
  ON DELETE RESTRICT;

-- qr_tokens.created_by_profile_id -> profiles.id (RESTRICT; NOT NULL)
ALTER TABLE public.qr_tokens
  DROP CONSTRAINT IF EXISTS qr_tokens_created_by_profile_id_profiles_id_fk;
ALTER TABLE public.qr_tokens
  ADD CONSTRAINT qr_tokens_created_by_profile_id_profiles_id_fk
  FOREIGN KEY (created_by_profile_id)
  REFERENCES public.profiles(id)
  ON DELETE RESTRICT;

-- leave_requests.student_id -> students.id (RESTRICT)
ALTER TABLE public.leave_requests
  DROP CONSTRAINT IF EXISTS leave_requests_student_id_students_id_fk;
ALTER TABLE public.leave_requests
  ADD CONSTRAINT leave_requests_student_id_students_id_fk
  FOREIGN KEY (student_id)
  REFERENCES public.students(id)
  ON DELETE RESTRICT;

COMMIT;

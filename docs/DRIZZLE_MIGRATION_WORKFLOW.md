# AttendFlow — Version-Controlled Drizzle Migration Workflow

AttendFlow uses **Drizzle ORM** and **Drizzle Kit** (`src/db/drizzle.config.ts`) to manage PostgreSQL 18.6 schema changes across `cloud_sql_development_database` and `attendflow_production` via committed SQL migrations in `./drizzle/`.

> **Critical Safety Rules**
> 1. **Never use `drizzle-kit push`** against development or production databases. Always use generated, reviewed SQL migrations (`drizzle-kit generate` + `drizzle-kit migrate`).
> 2. **Always take and verify a Cloud SQL backup** before running `db:baseline` or `db:migrate`.
> 3. **Always run migrations using `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD`** (never automatically during app startup with the least-privilege runtime `SQL_USER`).
> 4. **Always inspect target environment variables (`APP_ENV`, `SQL_HOST`, `SQL_DB_NAME`)** before applying any migration.

---

## 1. Directory Structure

```text
drizzle/
├── 0000_baseline_existing_schema.sql              # Safe idempotent 16-table pre-Phase-4 baseline
├── 0001_phase4_attendance_history_preservation.sql # Pending Phase 4 migration (columns + index + RESTRICT FKs)
└── meta/
    ├── _journal.json                              # Authoritative ordered migration journal
    ├── 0000_snapshot.json                         # Schema snapshot matching existing 16-table DB
    └── 0001_snapshot.json                         # Schema snapshot matching current src/db/schema.ts
```

Tracking table in PostgreSQL (created when baselining or migrating):
- Schema: `drizzle`
- Table: `drizzle.__drizzle_migrations` (`id`, `hash`, `created_at`)

---

## 2. Baseline Strategy (Existing vs. Fresh Databases)

Because `cloud_sql_development_database` already contains all 16 application tables (`profiles`, `batches`, `mentors`, `batch_mentors`, `students`, `batch_students`, `sessions`, `session_participants`, `attendance_records`, `qr_tokens`, `leave_requests`, `attendance_audit_logs`, `notifications`, `system_settings`, `admin_activity_logs`, `security_events`):

1. `0000_baseline_existing_schema.sql` uses `CREATE TABLE IF NOT EXISTS`, `CREATE [UNIQUE] INDEX IF NOT EXISTS`, and `pg_constraint` existence checks. It **never drops, recreates, or truncates existing tables** and **never overwrites existing records**.
2. On an **existing database**, run `npm run db:baseline -- --confirm-backup` first (after verifying all 16 tables exist and taking a backup). This records `0000_baseline_existing_schema` in `drizzle.__drizzle_migrations` without running DDL against the 16 existing tables, so `npm run db:migrate` applies **only** `0001_phase4_attendance_history_preservation.sql` onward.
3. On a **brand-new empty database** (e.g., staging or a newly provisioned `attendflow_production`), running `npm run db:migrate` executes `0000_baseline_existing_schema.sql` followed by `0001_phase4_attendance_history_preservation.sql` in sequence.

---

## 3. Generating, Reviewing, Checking, and Applying Migrations

### A. Generate a new migration (after editing `src/db/schema.ts`)
```bash
npm run db:generate -- --name=<descriptive_snake_case_name>
```

### B. Review the generated SQL carefully
Inspect the newly created `drizzle/000X_<name>.sql` and `drizzle/meta/_journal.json`:
- Verify there are no unintended `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, or `ON DELETE CASCADE` rules on historical tables.
- Add `IF EXISTS` / `IF NOT EXISTS` guards or data-backfill `UPDATE` statements only when safe and transactional.
- Confirm constraint names against `pg_constraint` on the target PostgreSQL database before `DROP CONSTRAINT` operations.

### C. Validate journal & snapshot integrity
```bash
npm run db:check
npm run db:status
```

### D. Apply migrations (ONLY after creating & verifying a Cloud SQL backup)
1. **Create an on-demand Cloud SQL backup** (see `docs/DATABASE_BACKUP_AND_RECOVERY.md`) and verify status is `SUCCESSFUL`.
2. **Verify target database environment**: confirm `SQL_DB_NAME`, `SQL_HOST`, and `APP_ENV` match your intended target (`cloud_sql_development_database` first; never run unverified migrations directly on production).
3. **If this is an existing database not yet tracked in `drizzle.__drizzle_migrations`:**
   ```bash
   npm run db:baseline -- --confirm-backup
   ```
4. **Apply pending migrations:**
   ```bash
   npm run db:migrate
   ```
5. **Confirm applied state:**
   ```bash
   npm run db:status
   ```

---

## 4. Rollback Procedure

Drizzle Kit does not auto-generate down-migrations. If a migration causes an issue after deployment:

1. **Application rollback (fast path for backward-compatible migrations):**
   - Deploy the previous Cloud Run / application revision. AttendFlow's backward-compatible runtime helpers (such as `src/server/session-archive-utils.ts`) tolerate additive columns cleanly.
2. **Forward-fix rollback SQL migration (for additive/constraint changes):**
   - Generate or author a **new forward migration** (`000X_revert_<change>.sql`) via `npm run db:generate` after reverting `src/db/schema.ts`, review it, back up the database, and apply with `npm run db:migrate`. Never edit or delete an already-applied migration file in `drizzle/`.
3. **Database point-in-time recovery (PITR) or backup restore (for destructive data issues):**
   - Follow `docs/DATABASE_BACKUP_AND_RECOVERY.md` to restore the pre-migration backup or PITR timestamp into a separate Cloud SQL instance, verify data integrity, and cut over safely.

# AttendFlow — Database Backup, PITR & Disaster Recovery Runbook

> **Important Status Notice:** Application code cannot modify or verify Google Cloud SQL backup settings. As of the last read-only PostgreSQL inspection, `archive_mode` is `off` (`wal_level = replica`), which indicates Point-in-Time Recovery (PITR) is **not yet active** on the connected Cloud SQL instance. Automated backups and PITR **must be enabled and verified directly in Google Cloud Console**.

---

## 1. Instance Reference

- **GCP Project:** `eminent-throne-q8spf`
- **Cloud SQL Region:** `asia-southeast1`
- **Current Development Database:** `cloud_sql_development_database` (PostgreSQL 18.6)
- **Production Database Target:** Separate Cloud SQL instance (see `docs/DATABASE_ENVIRONMENTS_AND_MIGRATIONS.md` in Phase 2)

---

## 2. Enabling Automated Daily Backups

### Option A — Google Cloud Console
1. Open **Google Cloud Console** → **SQL** → select project **`eminent-throne-q8spf`**.
2. Click your Cloud SQL PostgreSQL instance (development: `ai-studio-5fc95389`, and your dedicated production instance once created).
3. Click **Edit** (top toolbar) and expand the **Backups** section.
4. Check **Automate backups**.
5. Choose a **Backup window** during lowest expected attendance activity (for example, `02:00–06:00` local time).
6. Click **Save** (no restart is required for enabling automated backups).

### Option B — `gcloud` CLI
```bash
gcloud sql instances patch <INSTANCE_NAME> \
  --project=eminent-throne-q8spf \
  --backup-start-time=02:00
```

---

## 3. Configuring Backup Retention

Recommended retention targets:
- **Development / Staging:** `7–14` daily backups.
- **Production:** `30` daily automated backups (plus monthly on-demand pre-migration snapshots).

### Google Cloud Console
1. In **Backups** settings on the instance edit page, set **Number of backups to retain** to `30` (or `14` for development).
2. Under **Deletion protection**, enable **Prevent deletion** on the production Cloud SQL instance so an accidental CLI/UI action cannot delete the instance or its backups.

### `gcloud` CLI
```bash
gcloud sql instances patch <INSTANCE_NAME> \
  --project=eminent-throne-q8spf \
  --retained-backups-count=30 \
  --deletion-protection
```

---

## 4. Enabling Point-in-Time Recovery (PITR)

PITR continuously archives PostgreSQL WAL transaction logs so you can restore the database to any second within the retention window (essential for recovering from accidental `DELETE`/`UPDATE` queries).

### Google Cloud Console
1. Open **Edit** → **Backups** on the Cloud SQL instance.
2. Check **Enable point-in-time recovery**.
3. Set **Transaction log retention** to **`7` days** (maximum standard window).
4. Click **Save**.

### `gcloud` CLI
```bash
gcloud sql instances patch <INSTANCE_NAME> \
  --project=eminent-throne-q8spf \
  --enable-point-in-time-recovery \
  --retained-transaction-log-days=7
```

### Verification Checklist (Must Be Checked in GCP + SQL)
1. In Cloud Console → **Backups**, confirm **Automated backups: Enabled**, **Point-in-time recovery: Enabled**, and at least one **Completed** backup timestamp is listed.
2. Connect via `psql` or read-only query and confirm PostgreSQL now reports `archive_mode = on`:
   ```sql
   SELECT name, setting FROM pg_settings WHERE name IN ('wal_level', 'archive_mode');
   ```

---

## 5. Restoring a Backup or PITR Timestamp into a Separate Instance

**Never overwrite a live database in place during investigation or recovery.** Always restore or clone into a **new, separate Cloud SQL instance** first so you can inspect data safely before promoting or re-pointing traffic.

### A. Restoring an Automated / On-Demand Backup to a New Instance
1. In Cloud Console → **SQL** → select source instance → **Backups**.
2. Locate the target backup row, open its **Actions (`⋮`)** menu, and choose **Restore** (or use **Clone** for PITR).
3. Select **Restore to another instance** and create a new target instance (e.g., `attendflow-recovery-YYYYMMDD`).
4. Or via CLI:
   ```bash
   # List available backups
   gcloud sql backups list --instance=<SOURCE_INSTANCE> --project=eminent-throne-q8spf

   # Restore backup ID into a separate recovery instance
   gcloud sql instances create attendflow-recovery-$(date +%Y%m%d) \
     --project=eminent-throne-q8spf \
     --region=asia-southeast1 \
     --database-version=POSTGRES_18 \
     --tier=<MATCHING_TIER>

   gcloud sql backups restore <BACKUP_ID> \
     --restore-instance=attendflow-recovery-$(date +%Y%m%d) \
     --backup-instance=<SOURCE_INSTANCE> \
     --project=eminent-throne-q8spf
   ```

### B. Point-in-Time Recovery (Clone to Exact Timestamp)
1. In Cloud Console → **SQL** → select source instance → click **Clone**.
2. Choose **Clone from an earlier point in time**, specify the exact UTC timestamp just prior to the incident, and name the clone instance `attendflow-pitr-YYYYMMDD-HHMM`.
3. Or via CLI:
   ```bash
   gcloud sql instances clone <SOURCE_INSTANCE> attendflow-pitr-$(date +%Y%m%d%H%M) \
     --project=eminent-throne-q8spf \
     --point-in-time="YYYY-MM-DDTHH:MM:SS.000Z"
   ```

---

## 6. Testing Database Recovery (Monthly Drill Procedure)

Schedule a recovery drill before go-live and monthly thereafter:

1. **Create a temporary recovery clone** from the latest automated backup (or a recent PITR timestamp) into `attendflow-recovery-test`.
2. **Verify table & record integrity** (read-only queries on the recovery instance):
   ```sql
   SELECT current_database(), now();

   SELECT 'profiles' AS tbl, COUNT(*) FROM profiles
   UNION ALL SELECT 'students', COUNT(*) FROM students
   UNION ALL SELECT 'mentors', COUNT(*) FROM mentors
   UNION ALL SELECT 'batches', COUNT(*) FROM batches
   UNION ALL SELECT 'sessions', COUNT(*) FROM sessions
   UNION ALL SELECT 'attendance_records', COUNT(*) FROM attendance_records
   UNION ALL SELECT 'attendance_audit_logs', COUNT(*) FROM attendance_audit_logs
   UNION ALL SELECT 'leave_requests', COUNT(*) FROM leave_requests
   UNION ALL SELECT 'notifications', COUNT(*) FROM notifications;
   ```
3. **Verify critical constraints & indexes** exist (`attendance_records_unique_idx`, foreign keys, `system_settings`).
4. **Smoke test read-only app connectivity** (temporarily pointing a staging test service at the recovery instance—never production).
5. **Document & clean up:** Record drill date, recovery duration (RTO), and verified row counts, then **delete the temporary `attendflow-recovery-test` instance** so it does not incur ongoing billing.

---

## 7. Pre-Migration Backup Rule

Before applying **any** Drizzle schema migration or running any backfill script:
```bash
gcloud sql backups create \
  --instance=<INSTANCE_NAME> \
  --project=eminent-throne-q8spf \
  --description="Pre-migration snapshot $(date -u +%Y-%m-%dT%H:%M:%SZ)"
```
Wait until `STATUS` is `SUCCESSFUL` before proceeding with schema changes.

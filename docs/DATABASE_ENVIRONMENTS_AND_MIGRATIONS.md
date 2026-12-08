# AttendFlow — Database Environment Separation & Deployment Guide

> **Core Rule:** Never share a single database instance, database name, or database credentials between Development/Staging and Production. The current `cloud_sql_development_database` remains strictly for development.

---

## 1. Environment Topology

| Aspect | Development (`development`) | Production (`production`) |
| :--- | :--- | :--- |
| **Cloud SQL Instance** | Existing dev instance (`ai-studio-5fc95389`) | Dedicated prod instance (`attendflow-prod-sql`, region `asia-southeast1`) |
| **Database Name (`SQL_DB_NAME`)** | `cloud_sql_development_database` | `attendflow_production` |
| **Runtime App Role (`SQL_USER`)** | `attendflow_dev_app` (DML read/write only) | `attendflow_prod_app` (DML read/write only — **no DDL/DROP/ALTER**) |
| **Migration Role (`SQL_ADMIN_USER`)** | `attendflow_dev_admin` | `attendflow_prod_admin` (used **only** during controlled migrations) |
| **Secret Storage** | AI Studio / Dev Secret Config | **Google Cloud Secret Manager** (`prod-sql-*` secrets) |
| **Network Path** | Cloud SQL Auth Proxy Unix socket (`SQL_HOST`) | Private VPC IP or Cloud SQL Auth Proxy (`--add-cloudsql-instances`) + SSL enforced |
| **Deletion Protection** | Optional | **Mandatory (`--deletion-protection`)** |
| **Automated Backups & PITR** | Recommended (14-day retention) | **Mandatory (30-day backups + 7-day PITR)** |

---

## 2. Provisioning the Separate Production Database (Google Cloud Console / `gcloud`)

Perform these steps in Google Cloud Console or `gcloud` CLI (never from app runtime code):

```bash
# 1. Create isolated production PostgreSQL 18 instance with backups, PITR, SSL, and deletion protection
gcloud sql instances create attendflow-prod-sql \
  --project=eminent-throne-q8spf \
  --region=asia-southeast1 \
  --database-version=POSTGRES_18 \
  --tier=db-custom-2-4096 \
  --availability-type=REGIONAL \
  --backup-start-time=02:00 \
  --retained-backups-count=30 \
  --enable-point-in-time-recovery \
  --retained-transaction-log-days=7 \
  --require-ssl \
  --no-assign-ip \
  --network=projects/eminent-throne-q8spf/global/networks/default \
  --deletion-protection

# 2. Create the dedicated production database
gcloud sql databases create attendflow_production \
  --instance=attendflow-prod-sql \
  --project=eminent-throne-q8spf

# 3. Create separate least-privilege runtime user and migration admin user
gcloud sql users create attendflow_prod_app \
  --instance=attendflow-prod-sql \
  --project=eminent-throne-q8spf \
  --password="<GENERATE_STRONG_RANDOM_PASSWORD>"

gcloud sql users create attendflow_prod_admin \
  --instance=attendflow-prod-sql \
  --project=eminent-throne-q8spf \
  --password="<GENERATE_DIFFERENT_STRONG_RANDOM_PASSWORD>"
```

### Least-Privilege SQL Grants (Run once on `attendflow_production` as `postgres` / admin)
Ensure the runtime app user (`SQL_USER`) can read/write application tables and use sequences, while **cannot** alter or drop tables:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO attendflow_prod_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO attendflow_prod_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO attendflow_prod_app;

ALTER DEFAULT PRIVILEGES FOR ROLE attendflow_prod_admin IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO attendflow_prod_app;
ALTER DEFAULT PRIVILEGES FOR ROLE attendflow_prod_admin IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO attendflow_prod_app;
```

---

## 3. Preventing Development Deployments from Touching Production Data

1. **Disjoint Cloud Run Services & Service Accounts:**
   - **Dev Cloud Run Service** uses `attendflow-dev-sa@eminent-throne-q8spf.iam.gserviceaccount.com` with IAM permission `roles/cloudsql.client` restricted (via IAM condition) to the dev instance only, and Secret Manager access restricted to `dev-*` secrets.
   - **Prod Cloud Run Service** uses `attendflow-prod-sa@eminent-throne-q8spf.iam.gserviceaccount.com` with Secret Manager access restricted to `prod-*` secrets.
2. **Never Copy Production Data to Development Unsanitized:**
   - Do not load raw production backups or `pg_dump` exports into `cloud_sql_development_database` without explicit authorization and PII anonymization (stripping emails, phone numbers, GPS coordinates, and leave attachments).
3. **Separate Firebase Projects / Authorized Domains (Recommended):**
   - Keep `eminent-throne-q8spf` or dedicated production auth domain restrictions tight, and never point local/dev `SQL_HOST` or `SQL_DB_NAME` at `attendflow_production`.
4. **Migration Target Guard:**
   - Always verify `SQL_DB_NAME`, `SQL_HOST`, and `APP_ENV` before running any Drizzle migration command. Never run `drizzle-kit push` against production—use reviewed SQL migrations (`drizzle-kit migrate`) only.

---

## 3.1. Transport-Aware SSL/TLS & Connection Pool Budgeting

Both runtime pooling (`src/db/index.ts`) and Drizzle Kit (`src/db/drizzle.config.ts`) share `src/db/connection-config.ts`:

- **Cloud SQL Auth Proxy (Unix Socket — `SQL_HOST` starts with `/`):**
  - Supported `SQL_SSL_MODE`: `auto` (default) or `proxy-socket`.
  - Disables PostgreSQL-level SSL handshake over the local Unix socket (`ssl: false`) because the Cloud SQL Auth Proxy terminates encrypted mTLS + IAM authentication with Cloud SQL.
- **Direct TCP (`SQL_HOST` is a hostname or IP):**
  - Supported `SQL_SSL_MODE`: `auto` (default) or `verify-full`.
  - **Requires** `SQL_SSL_CA_PATH` pointing to a readable PEM Cloud SQL Server CA certificate and enforces `rejectUnauthorized: true`. Missing or invalid certificates fail fast and never fall back to unencrypted TCP.
- **Connection Pool Sizing (`SQL_POOL_MAX` vs. PostgreSQL `max_connections = 50`):**
  - `SQL_POOL_MAX` defaults to `5` (validated integer in `1..20`) with `idleTimeoutMillis: 30000` and `connectionTimeoutMillis: 15000`.
  - Formula: `(Cloud Run max-instances × SQL_POOL_MAX) + 10 (admin/migrations/health headroom) <= max_connections`.
  - With `max_connections = 50` and `SQL_POOL_MAX = 5`, set Cloud Run `--max-instances=8` (max `40` runtime connections + `10` reserved).

---

## 4. Safe Migration & Deployment Workflow

See **`docs/DRIZZLE_MIGRATION_WORKFLOW.md`** for full baseline, execution, and rollback procedures.

1. **Develop & Generate:**
   - Edit `src/db/schema.ts`.
   - Generate version-controlled SQL migration files into `./drizzle/` using `npm run db:generate -- --name=<change_name>`.
   - Validate the journal and status with `npm run db:check` and `npm run db:status`.
   - Inspect the generated SQL manually to ensure **zero destructive `DROP COLUMN` / `DROP TABLE` / `TRUNCATE` statements** without an explicit data-backfill plan.
2. **Test on Development First:**
   - Take a dev backup snapshot.
   - Register the baseline on an untracked existing DB (`npm run db:baseline -- --confirm-backup`), then apply migrations (`npm run db:migrate`) to `cloud_sql_development_database`.
   - Verify `information_schema.columns`, foreign keys, indexes, and run full AttendFlow end-to-end checks.
3. **Promote to Production:**
   - Create an **on-demand Cloud SQL backup** on `attendflow-prod-sql` and wait for `SUCCESSFUL` status.
   - Run reviewed migrations against `attendflow_production` using `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` inside an authorized maintenance job (not automatically on app container boot).
   - Deploy the new Cloud Run revision pointing `SQL_USER` / `SQL_PASSWORD` to `attendflow_production`.
   - Verify `/api/health`, authentication, and key read/write flows; if an issue occurs, roll back the Cloud Run revision (backward-compatible migrations preserve compatibility) or restore from the pre-migration backup into a separate recovery instance.

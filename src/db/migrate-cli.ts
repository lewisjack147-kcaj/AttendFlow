import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { Pool } from 'pg';
import { resolveSslConfig } from './connection-config.ts';

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface JournalFile {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

const EXPECTED_BASELINE_TABLES = [
  'admin_activity_logs',
  'attendance_audit_logs',
  'attendance_records',
  'batch_mentors',
  'batch_students',
  'batches',
  'leave_requests',
  'mentors',
  'notifications',
  'profiles',
  'qr_tokens',
  'security_events',
  'session_participants',
  'sessions',
  'students',
  'system_settings',
];

function loadJournalAndFiles(migrationsDir = path.resolve(process.cwd(), 'drizzle')) {
  const journalPath = path.join(migrationsDir, 'meta', '_journal.json');
  if (!fs.existsSync(journalPath)) {
    throw new Error(`Migration journal not found at ${journalPath}`);
  }
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as JournalFile;
  const entries = journal.entries.map((entry) => {
    const sqlPath = path.join(migrationsDir, `${entry.tag}.sql`);
    if (!fs.existsSync(sqlPath)) {
      throw new Error(`Missing SQL migration file for journal entry: ${entry.tag}.sql`);
    }
    const content = fs.readFileSync(sqlPath, 'utf8');
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    return { ...entry, sqlPath, hash };
  });
  return { journal, entries };
}

function createMigrationPool(requireAdmin: boolean): Pool {
  const host = process.env.SQL_HOST?.trim();
  const database = process.env.SQL_DB_NAME?.trim();
  const user = requireAdmin
    ? process.env.SQL_ADMIN_USER?.trim()
    : (process.env.SQL_ADMIN_USER?.trim() || process.env.SQL_USER?.trim());
  const password = requireAdmin
    ? process.env.SQL_ADMIN_PASSWORD
    : (process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD);

  if (!host || !database || !user || !password) {
    throw new Error(
      requireAdmin
        ? 'Missing required admin DB env vars (SQL_HOST, SQL_DB_NAME, SQL_ADMIN_USER, SQL_ADMIN_PASSWORD).'
        : 'Missing required DB env vars (SQL_HOST, SQL_DB_NAME, SQL_USER/SQL_ADMIN_USER).'
    );
  }

  return new Pool({
    host,
    database,
    user,
    password,
    max: 2,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
    ssl: resolveSslConfig({
      host,
      sslModeRaw: process.env.SQL_SSL_MODE,
      sslCaPath: process.env.SQL_SSL_CA_PATH,
    }),
  });
}

async function runStatus() {
  const { entries } = loadJournalAndFiles();
  const pool = createMigrationPool(false);
  try {
    const tblRes = await pool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    );
    const existingTables = new Set(tblRes.rows.map((r) => r.tablename));
    const missingBaseline = EXPECTED_BASELINE_TABLES.filter((t) => !existingTables.has(t));

    const migTableRes = await pool.query<{ exists: boolean }>(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations'
      ) AS exists
    `);
    const hasMigTable = Boolean(migTableRes.rows[0]?.exists);

    let appliedRows: Array<{ id: number; hash: string; created_at: string }> = [];
    if (hasMigTable) {
      const rowsRes = await pool.query<{ id: number; hash: string; created_at: string }>(
        `SELECT id, hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at ASC`
      );
      appliedRows = rowsRes.rows;
    }

    const lastAppliedTs =
      appliedRows.length > 0 ? Math.max(...appliedRows.map((r) => Number(r.created_at))) : -1;

    console.log('AttendFlow Drizzle Migration Status (read-only)');
    console.log(`Target database: ${process.env.SQL_DB_NAME} (${process.env.APP_ENV || 'development'})`);
    console.log(`Public tables found: ${existingTables.size} (baseline missing: ${missingBaseline.length})`);
    console.log(`Tracking table drizzle.__drizzle_migrations: ${hasMigTable ? 'present' : 'not initialized yet'}`);
    console.log('Journal entries:');
    for (const entry of entries) {
      const applied = lastAppliedTs >= entry.when;
      console.log(
        `  - [${applied ? 'APPLIED' : 'PENDING'}] ${entry.tag} (when=${entry.when}, sha256=${entry.hash.slice(0, 12)}...)`
      );
    }
  } finally {
    await pool.end();
  }
}

async function registerBaseline(confirmBackup: boolean) {
  if (!confirmBackup) {
    console.error(
      'Refusing to register baseline without --confirm-backup. Verify a recent Cloud SQL backup first.'
    );
    process.exit(1);
  }

  const { entries } = loadJournalAndFiles();
  const baseline = entries[0];
  if (!baseline || !baseline.tag.startsWith('0000_')) {
    throw new Error('Baseline migration (0000_*) not found in drizzle/meta/_journal.json.');
  }

  const pool = createMigrationPool(true);
  try {
    const tblRes = await pool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
    );
    const existingTables = new Set(tblRes.rows.map((r) => r.tablename));
    const missingBaseline = EXPECTED_BASELINE_TABLES.filter((t) => !existingTables.has(t));
    if (missingBaseline.length > 0) {
      throw new Error(
        `Cannot baseline: missing expected existing tables (${missingBaseline.join(', ')}). Use db:migrate on an empty database instead.`
      );
    }

    await pool.query('BEGIN');
    await pool.query(`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `);
    const existing = await pool.query<{ id: number; created_at: string }>(
      `SELECT id, created_at::text FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC`
    );
    if (existing.rows.length > 0) {
      await pool.query('ROLLBACK');
      console.log('Baseline/migration tracking already initialized; no changes made.');
      return;
    }

    await pool.query(
      `INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES ($1, $2)`,
      [baseline.hash, baseline.when]
    );
    await pool.query('COMMIT');
    console.log(
      `Recorded baseline ${baseline.tag} (when=${baseline.when}) in drizzle.__drizzle_migrations without modifying existing tables.`
    );
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await pool.end();
  }
}

const command = process.argv[2] || 'status';
const confirmBackup = process.argv.includes('--confirm-backup');

if (command === 'status') {
  runStatus().catch((err) => {
    console.error('db:status failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
} else if (command === 'baseline') {
  registerBaseline(confirmBackup).catch((err) => {
    console.error('db:baseline failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
} else {
  console.error(`Unknown command "${command}". Supported: status, baseline --confirm-backup`);
  process.exit(1);
}

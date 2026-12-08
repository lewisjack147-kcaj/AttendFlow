import { desc, eq, inArray, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { db } from '../db/index.ts';
import { sessions } from '../db/schema.ts';

export type SessionRow = typeof sessions.$inferSelect;
export type NewSessionValues = Omit<
  typeof sessions.$inferInsert,
  'id' | 'createdAt' | 'updatedAt' | 'archivedAt' | 'archivedByProfileId'
> & {
  archivedAt?: Date | null;
  archivedByProfileId?: number | null;
};

// Pre-migration fallback definition omitting archived_at / archived_by_profile_id so
// Drizzle INSERT queries do not reference unmigrated columns before Phase 4 DDL runs.
const sessionsLegacyTable = pgTable('sessions', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  sessionType: text('session_type').notNull().default('Regular Internship Session'),
  description: text('description'),
  sessionDate: text('session_date').notNull(),
  startTime: text('start_time'),
  endTime: text('end_time'),
  mode: text('mode').notNull().default('offline'),
  locationOrLink: text('location_or_link'),
  status: text('status').notNull().default('upcoming'),
  batchId: integer('batch_id'),
  mentorId: integer('mentor_id'),
  createdByProfileId: integer('created_by_profile_id').notNull(),
  isEligible: boolean('is_eligible').notNull().default(true),
  requireLocation: boolean('require_location').notNull().default(false),
  locationLat: doublePrecision('location_lat'),
  locationLng: doublePrecision('location_lng'),
  allowedRadiusMeters: integer('allowed_radius_meters').notNull().default(150),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

const baseSessionColumns = {
  id: sessions.id,
  title: sessions.title,
  sessionType: sessions.sessionType,
  description: sessions.description,
  sessionDate: sessions.sessionDate,
  startTime: sessions.startTime,
  endTime: sessions.endTime,
  mode: sessions.mode,
  locationOrLink: sessions.locationOrLink,
  status: sessions.status,
  batchId: sessions.batchId,
  mentorId: sessions.mentorId,
  createdByProfileId: sessions.createdByProfileId,
  isEligible: sessions.isEligible,
  requireLocation: sessions.requireLocation,
  locationLat: sessions.locationLat,
  locationLng: sessions.locationLng,
  allowedRadiusMeters: sessions.allowedRadiusMeters,
  createdAt: sessions.createdAt,
  updatedAt: sessions.updatedAt,
};

const fullSessionColumns = {
  ...baseSessionColumns,
  archivedAt: sessions.archivedAt,
  archivedByProfileId: sessions.archivedByProfileId,
};

let cachedHasArchiveColumns: boolean | null = null;
let lastCheckedMs = 0;
const RECHECK_INTERVAL_MS = 10_000;

export async function hasSessionArchiveColumns(): Promise<boolean> {
  if (cachedHasArchiveColumns === true) return true;
  const now = Date.now();
  if (cachedHasArchiveColumns === false && now - lastCheckedMs < RECHECK_INTERVAL_MS) {
    return false;
  }

  try {
    const result = await db.execute(sql`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'sessions'
        AND column_name IN ('archived_at', 'archived_by_profile_id')
    `);
    const found = new Set(
      (result.rows as Array<{ column_name?: string }>).map((r) => r.column_name)
    );
    cachedHasArchiveColumns =
      found.has('archived_at') && found.has('archived_by_profile_id');
    lastCheckedMs = now;
    return cachedHasArchiveColumns;
  } catch {
    cachedHasArchiveColumns = false;
    lastCheckedMs = now;
    return false;
  }
}

function normalizeBaseRow(
  row: Omit<SessionRow, 'archivedAt' | 'archivedByProfileId'>
): SessionRow {
  return {
    ...row,
    archivedAt: row.status === 'archived' ? row.updatedAt : null,
    archivedByProfileId: null,
  };
}

export function isArchivedSession(session: {
  status: string;
  archivedAt?: Date | string | null;
}): boolean {
  return session.status === 'archived' || Boolean(session.archivedAt);
}

export async function selectAllSessionsOrdered(): Promise<SessionRow[]> {
  if (await hasSessionArchiveColumns()) {
    return db
      .select(fullSessionColumns)
      .from(sessions)
      .orderBy(desc(sessions.sessionDate), desc(sessions.id));
  }
  const rows = await db
    .select(baseSessionColumns)
    .from(sessions)
    .orderBy(desc(sessions.sessionDate), desc(sessions.id));
  return rows.map(normalizeBaseRow);
}

export async function selectSessionById(id: number): Promise<SessionRow | null> {
  if (await hasSessionArchiveColumns()) {
    const rows = await db
      .select(fullSessionColumns)
      .from(sessions)
      .where(eq(sessions.id, id))
      .limit(1);
    return rows[0] ?? null;
  }
  const rows = await db
    .select(baseSessionColumns)
    .from(sessions)
    .where(eq(sessions.id, id))
    .limit(1);
  return rows[0] ? normalizeBaseRow(rows[0]) : null;
}

export async function selectSessionsByIds(ids: number[]): Promise<SessionRow[]> {
  if (ids.length === 0) return [];
  if (await hasSessionArchiveColumns()) {
    return db
      .select(fullSessionColumns)
      .from(sessions)
      .where(inArray(sessions.id, ids))
      .orderBy(desc(sessions.sessionDate), desc(sessions.id));
  }
  const rows = await db
    .select(baseSessionColumns)
    .from(sessions)
    .where(inArray(sessions.id, ids))
    .orderBy(desc(sessions.sessionDate), desc(sessions.id));
  return rows.map(normalizeBaseRow);
}

export async function selectUpcomingSessions(): Promise<SessionRow[]> {
  if (await hasSessionArchiveColumns()) {
    return db
      .select(fullSessionColumns)
      .from(sessions)
      .where(eq(sessions.status, 'upcoming'))
      .orderBy(desc(sessions.sessionDate), desc(sessions.id));
  }
  const rows = await db
    .select(baseSessionColumns)
    .from(sessions)
    .where(eq(sessions.status, 'upcoming'))
    .orderBy(desc(sessions.sessionDate), desc(sessions.id));
  return rows.map(normalizeBaseRow);
}

export async function insertSessionSafe(values: NewSessionValues): Promise<SessionRow> {
  if (await hasSessionArchiveColumns()) {
    const [created] = await db
      .insert(sessions)
      .values(values)
      .returning(fullSessionColumns);
    return created;
  }
  const { archivedAt: _archivedAt, archivedByProfileId: _archivedBy, ...baseValues } = values;
  const [created] = await db
    .insert(sessionsLegacyTable)
    .values(baseValues)
    .returning();
  return normalizeBaseRow(created);
}

export async function updateSessionSafe(
  id: number,
  patch: Record<string, unknown>
): Promise<SessionRow> {
  if (await hasSessionArchiveColumns()) {
    const [updated] = await db
      .update(sessions)
      .set(patch)
      .where(eq(sessions.id, id))
      .returning(fullSessionColumns);
    return updated;
  }
  const { archivedAt: _archivedAt, archivedByProfileId: _archivedBy, ...basePatch } = patch;
  const [updated] = await db
    .update(sessions)
    .set(basePatch)
    .where(eq(sessions.id, id))
    .returning(baseSessionColumns);
  const normalized = normalizeBaseRow(updated);
  if (patch.archivedAt instanceof Date) {
    normalized.archivedAt = patch.archivedAt;
  }
  if (typeof patch.archivedByProfileId === 'number') {
    normalized.archivedByProfileId = patch.archivedByProfileId;
  }
  return normalized;
}

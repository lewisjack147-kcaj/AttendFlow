import { Request, Response, NextFunction } from 'express';
import { eq, inArray, count } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  profiles,
  mentors,
  students,
  batchMentors,
  batchStudents,
} from '../db/schema.ts';
import { selectAllSessionsOrdered } from './session-archive-utils.ts';

export type UserRole = 'admin' | 'mentor' | 'student';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: UserRole;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  authUid?: string;
  trueProfile?: UserProfile;
  effectiveProfile?: UserProfile;
  effectiveRole?: UserRole;
  effectiveMentorId?: number | null;
  effectiveStudentId?: number | null;
  isPreviewMode?: boolean;
}

const BOOTSTRAP_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'lewisjack147@gmail.com').toLowerCase();

export async function getOrCreateProfile(
  uid: string,
  email: string,
  fullName: string,
  avatarUrl: string | null
): Promise<UserProfile> {
  const normalizedEmail = email.trim().toLowerCase();

  const existingByUid = await db
    .select()
    .from(profiles)
    .where(eq(profiles.uid, uid))
    .limit(1);

  if (existingByUid.length > 0) {
    const p = existingByUid[0];
    if (p.email !== normalizedEmail || (avatarUrl && p.avatarUrl !== avatarUrl)) {
      const updated = await db
        .update(profiles)
        .set({
          email: normalizedEmail,
          avatarUrl: avatarUrl || p.avatarUrl,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, p.id))
        .returning();
      return updated[0] as UserProfile;
    }
    return p as UserProfile;
  }

  const existingByEmail = await db
    .select()
    .from(profiles)
    .where(eq(profiles.email, normalizedEmail))
    .limit(1);

  if (existingByEmail.length > 0) {
    const updated = await db
      .update(profiles)
      .set({
        uid,
        avatarUrl: avatarUrl || existingByEmail[0].avatarUrl,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, existingByEmail[0].id))
      .returning();
    return updated[0] as UserProfile;
  }

  const [{ value: profileCount }] = await db.select({ value: count() }).from(profiles);
  const mentorMatch = await db
    .select()
    .from(mentors)
    .where(eq(mentors.email, normalizedEmail))
    .limit(1);
  const studentMatch = await db
    .select()
    .from(students)
    .where(eq(students.email, normalizedEmail))
    .limit(1);

  let assignedRole: UserRole = 'student';
  if (profileCount === 0 || normalizedEmail === BOOTSTRAP_ADMIN_EMAIL) {
    assignedRole = 'admin';
  } else if (mentorMatch.length > 0) {
    assignedRole = 'mentor';
  } else if (studentMatch.length > 0) {
    assignedRole = 'student';
  }

  const inserted = await db
    .insert(profiles)
    .values({
      uid,
      email: normalizedEmail,
      fullName: fullName || normalizedEmail.split('@')[0],
      avatarUrl,
      role: assignedRole,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: {
        email: normalizedEmail,
        updatedAt: new Date(),
      },
    })
    .returning();

  const created = inserted[0] as UserProfile;

  if (mentorMatch.length > 0 && !mentorMatch[0].profileId) {
    await db
      .update(mentors)
      .set({ profileId: created.id })
      .where(eq(mentors.id, mentorMatch[0].id));
  }

  if (studentMatch.length > 0 && !studentMatch[0].profileId) {
    await db
      .update(students)
      .set({ profileId: created.id, photoUrl: studentMatch[0].photoUrl || avatarUrl })
      .where(eq(students.id, studentMatch[0].id));
  } else if (assignedRole === 'student' && studentMatch.length === 0) {
    const code = `INT-${new Date().getFullYear()}-${String(created.id).padStart(4, '0')}`;
    await db
      .insert(students)
      .values({
        profileId: created.id,
        studentCode: code,
        fullName: created.fullName,
        email: created.email,
        photoUrl: created.avatarUrl,
        isActive: true,
      })
      .onConflictDoNothing();
  }

  return created;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Unauthorized: Empty token' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email) {
      return res.status(401).json({ error: 'Unauthorized: Account email is required' });
    }

    const profile = await getOrCreateProfile(
      decoded.uid,
      decoded.email,
      decoded.name || decoded.email.split('@')[0],
      decoded.picture || null
    );

    if (!profile.isActive) {
      return res.status(403).json({
        error: 'Your account has been deactivated. Please contact an administrator.',
      });
    }

    req.authUid = decoded.uid;
    req.trueProfile = profile;
    req.effectiveProfile = profile;
    req.effectiveRole = profile.role;
    req.isPreviewMode = false;

    // Verified Admin-only workspace role preview (never honored for non-admin users)
    const previewRoleHeader = req.headers['x-preview-role'] as string | undefined;
    const previewEntityIdHeader = req.headers['x-preview-entity-id'] as string | undefined;

    if (profile.role === 'admin' && previewRoleHeader) {
      if (previewRoleHeader === 'mentor') {
        const parsedId = previewEntityIdHeader ? Number(previewEntityIdHeader) : NaN;
        let mentorRow = Number.isInteger(parsedId) && parsedId > 0
          ? (await db.select().from(mentors).where(eq(mentors.id, parsedId)).limit(1))[0]
          : undefined;
        if (!mentorRow) {
          mentorRow = (await db.select().from(mentors).limit(1))[0];
        }
        if (mentorRow) {
          req.effectiveRole = 'mentor';
          req.effectiveMentorId = mentorRow.id;
          req.isPreviewMode = true;
        }
      } else if (previewRoleHeader === 'student') {
        const parsedId = previewEntityIdHeader ? Number(previewEntityIdHeader) : NaN;
        let studentRow = Number.isInteger(parsedId) && parsedId > 0
          ? (await db.select().from(students).where(eq(students.id, parsedId)).limit(1))[0]
          : undefined;
        if (!studentRow) {
          studentRow = (await db.select().from(students).limit(1))[0];
        }
        if (studentRow) {
          req.effectiveRole = 'student';
          req.effectiveStudentId = studentRow.id;
          req.isPreviewMode = true;
        }
      }
    }

    if (!req.isPreviewMode) {
      if (req.effectiveRole === 'mentor') {
        const m = await db
          .select()
          .from(mentors)
          .where(eq(mentors.profileId, profile.id))
          .limit(1);
        const byEmail =
          m.length > 0
            ? m
            : await db.select().from(mentors).where(eq(mentors.email, profile.email)).limit(1);
        req.effectiveMentorId = byEmail[0]?.id ?? null;
      } else if (req.effectiveRole === 'student') {
        const s = await db
          .select()
          .from(students)
          .where(eq(students.profileId, profile.id))
          .limit(1);
        const byEmail =
          s.length > 0
            ? s
            : await db.select().from(students).where(eq(students.email, profile.email)).limit(1);
        req.effectiveStudentId = byEmail[0]?.id ?? null;
      }
    }

    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.effectiveRole || !allowedRoles.includes(req.effectiveRole)) {
      return res.status(403).json({
        error: 'Forbidden: You do not have permission to perform this action',
      });
    }
    next();
  };
}

export async function getAuthorizedBatchIdsForMentor(mentorId: number): Promise<number[]> {
  const rows = await db
    .select({ batchId: batchMentors.batchId })
    .from(batchMentors)
    .where(eq(batchMentors.mentorId, mentorId));
  return rows.map((r) => r.batchId);
}

export async function getAuthorizedStudentIdsForMentor(mentorId: number): Promise<number[]> {
  const batchIds = await getAuthorizedBatchIdsForMentor(mentorId);
  if (batchIds.length === 0) return [];
  const rows = await db
    .select({ studentId: batchStudents.studentId })
    .from(batchStudents)
    .where(inArray(batchStudents.batchId, batchIds));
  return Array.from(new Set(rows.map((r) => r.studentId)));
}

export async function canMentorAccessSession(
  mentorId: number | null | undefined,
  profileId: number,
  sessionRow: { mentorId: number | null; batchId: number | null; createdByProfileId: number }
): Promise<boolean> {
  if (sessionRow.createdByProfileId === profileId) return true;
  if (!mentorId) return false;
  if (sessionRow.mentorId === mentorId) return true;
  if (sessionRow.batchId) {
    const batchIds = await getAuthorizedBatchIdsForMentor(mentorId);
    if (batchIds.includes(sessionRow.batchId)) return true;
  }
  return false;
}

export async function getAuthorizedSessionIdsForMentor(
  mentorId: number | null | undefined,
  profileId: number
): Promise<number[]> {
  const allSessions = await selectAllSessionsOrdered();
  const batchIds = mentorId ? await getAuthorizedBatchIdsForMentor(mentorId) : [];
  return allSessions
    .filter(
      (s) =>
        s.createdByProfileId === profileId ||
        (mentorId && s.mentorId === mentorId) ||
        (s.batchId !== null && batchIds.includes(s.batchId))
    )
    .map((s) => s.id);
}

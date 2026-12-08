import crypto from 'crypto';
import { Router } from 'express';
import { eq, desc, inArray, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  sessions,
  sessionParticipants,
  students,
  mentors,
  batches,
  batchStudents,
  attendanceRecords,
  attendanceAuditLogs,
  qrTokens,
  profiles,
  securityEvents,
} from '../db/schema.ts';
import {
  insertSessionSafe,
  isArchivedSession,
  selectAllSessionsOrdered,
  selectSessionById,
  updateSessionSafe,
} from './session-archive-utils.ts';
import {
  AuthRequest,
  requireAuth,
  requireRole,
  canMentorAccessSession,
  getAuthorizedSessionIdsForMentor,
  getAuthorizedStudentIdsForMentor,
} from './auth.ts';
import {
  getPolicySettings,
  computeLateMinutes,
  createNotificationIfNotDuplicate,
  evaluateLowAttendanceAlertsForStudents,
} from './attendance-utils.ts';
import { calculateDistanceMeters, logAdminActivity, logSecurityEvent } from './audit-security.ts';

export const sessionsRouter = Router();

const RUNTIME_QR_SECRET = process.env.QR_HMAC_SECRET || crypto.randomBytes(32).toString('hex');

function signQrPayload(sessionId: number, nonce: string, expUnix: number): string {
  const payload = `${sessionId}.${nonce}.${expUnix}`;
  const sig = crypto.createHmac('sha256', RUNTIME_QR_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function verifyQrSignature(token: string): { sessionId: number; expUnix: number } | null {
  const parts = token.trim().split('.');
  if (parts.length !== 4) return null;
  const [sidStr, nonce, expStr, sig] = parts;
  const sessionId = Number(sidStr);
  const expUnix = Number(expStr);
  if (!Number.isInteger(sessionId) || sessionId <= 0 || !Number.isFinite(expUnix) || !nonce || !sig) {
    return null;
  }
  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_QR_SECRET)
    .update(`${sidStr}.${nonce}.${expStr}`)
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  return { sessionId, expUnix };
}

async function resolveSessionParticipants(
  selectionMode: string,
  batchId: number | null,
  selectedStudentIds: number[] | undefined,
  actorRole: string,
  mentorId: number | null | undefined
): Promise<number[]> {
  if (selectionMode === 'all_active') {
    const activeStudents = await db.select().from(students).where(eq(students.isActive, true));
    let ids = activeStudents.map((s) => s.id);
    if (actorRole === 'mentor' && mentorId) {
      const allowed = new Set(await getAuthorizedStudentIdsForMentor(mentorId));
      if (allowed.size > 0) {
        ids = ids.filter((id) => allowed.has(id));
      }
    }
    if (batchId) {
      const bRows = await db.select().from(batchStudents).where(eq(batchStudents.batchId, batchId));
      const bSet = new Set(bRows.map((b) => b.studentId));
      ids = ids.filter((id) => bSet.has(id));
    }
    return ids;
  }

  if (selectionMode === 'batch' && batchId) {
    const bRows = await db.select().from(batchStudents).where(eq(batchStudents.batchId, batchId));
    const activeRows = await db.select({ id: students.id }).from(students).where(eq(students.isActive, true));
    const activeSet = new Set(activeRows.map((r) => r.id));
    return bRows.map((b) => b.studentId).filter((id) => activeSet.has(id));
  }

  if (Array.isArray(selectedStudentIds) && selectedStudentIds.length > 0) {
    const valid = selectedStudentIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    return Array.from(new Set(valid));
  }

  return [];
}

async function getSessionQrTelemetry(sessionId: number) {
  const [partRows, recRows, allStudents] = await Promise.all([
    db.select({ studentId: sessionParticipants.studentId }).from(sessionParticipants).where(eq(sessionParticipants.sessionId, sessionId)),
    db.select().from(attendanceRecords).where(eq(attendanceRecords.sessionId, sessionId)).orderBy(desc(attendanceRecords.updatedAt)),
    db.select({ id: students.id, fullName: students.fullName, studentCode: students.studentCode }).from(students),
  ]);
  const stMap = new Map(allStudents.map((s) => [s.id, s]));
  const assignedCount = partRows.length;
  const presentCount = recRows.filter((r) => r.status === 'present' || r.status === 'late').length;
  const remainingCount = Math.max(0, assignedCount - presentCount);
  const recentCheckIns = recRows
    .filter((r) => r.markMethod === 'qr')
    .slice(0, 12)
    .map((r) => ({
      id: r.id,
      studentId: r.studentId,
      studentName: stMap.get(r.studentId)?.fullName || 'Student',
      studentCode: stMap.get(r.studentId)?.studentCode || '',
      status: r.status,
      lateMinutes: r.lateMinutes,
      checkInTime: r.checkInTime,
      distanceMeters: r.distanceMeters,
    }));

  return { assignedCount, presentCount, remainingCount, recentCheckIns };
}

// List sessions scoped by role (excludes archived sessions by default unless includeArchived=true or status=archived/all)
sessionsRouter.get('/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    let sessionList = await selectAllSessionsOrdered();
    const includeArchived =
      req.query.includeArchived === 'true' ||
      req.query.status === 'archived' ||
      req.query.status === 'all';
    if (!includeArchived) {
      sessionList = sessionList.filter((s) => !isArchivedSession(s));
    }

    if (req.effectiveRole === 'mentor') {
      const allowedIds = await getAuthorizedSessionIdsForMentor(
        req.effectiveMentorId,
        req.trueProfile!.id
      );
      const set = new Set(allowedIds);
      sessionList = sessionList.filter((s) => set.has(s.id));
    } else if (req.effectiveRole === 'student') {
      if (!req.effectiveStudentId) return res.json([]);
      const partRows = await db
        .select({ sessionId: sessionParticipants.sessionId })
        .from(sessionParticipants)
        .where(eq(sessionParticipants.studentId, req.effectiveStudentId));
      const set = new Set(partRows.map((p) => p.sessionId));
      sessionList = sessionList.filter((s) => set.has(s.id));
    }

    if (sessionList.length === 0) return res.json([]);

    const sIds = sessionList.map((s) => s.id);
    const [allParts, allRecs, allBatches, allMentors] = await Promise.all([
      db.select().from(sessionParticipants).where(inArray(sessionParticipants.sessionId, sIds)),
      db.select().from(attendanceRecords).where(inArray(attendanceRecords.sessionId, sIds)),
      db.select().from(batches),
      db.select().from(mentors),
    ]);

    const batchMap = new Map(allBatches.map((b) => [b.id, b]));
    const mentorMap = new Map(allMentors.map((m) => [m.id, m]));

    const enriched = sessionList.map((s) => {
      const assignedIds = allParts.filter((p) => p.sessionId === s.id).map((p) => p.studentId);
      const recs = allRecs.filter((r) => r.sessionId === s.id);
      const myRecord =
        req.effectiveRole === 'student' && req.effectiveStudentId
          ? recs.find((r) => r.studentId === req.effectiveStudentId) || null
          : null;

      const presentCount = recs.filter((r) => r.status === 'present').length;
      const lateCount = recs.filter((r) => r.status === 'late').length;
      const absentCount = recs.filter((r) => r.status === 'absent').length;
      const excusedCount = recs.filter((r) => r.status === 'excused' || r.status === 'leave').length;

      return {
        ...s,
        batchName: s.batchId ? batchMap.get(s.batchId)?.name || null : null,
        mentorName: s.mentorId ? mentorMap.get(s.mentorId)?.fullName || null : null,
        assignedCount: assignedIds.length,
        assignedStudentIds: req.effectiveRole === 'student' ? undefined : assignedIds,
        presentCount,
        lateCount,
        absentCount,
        excusedCount,
        markedCount: recs.length,
        myAttendance: myRecord,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('GET /api/sessions failed:', error);
    res.status(500).json({ error: 'Failed to load sessions' });
  }
});

// Get single session with assigned students and attendance records
sessionsRouter.get('/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }

    const session = await selectSessionById(id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    if (req.effectiveRole === 'mentor') {
      const ok = await canMentorAccessSession(
        req.effectiveMentorId,
        req.trueProfile!.id,
        session
      );
      if (!ok) return res.status(403).json({ error: 'Forbidden: Not authorized for this session' });
    } else if (req.effectiveRole === 'student') {
      if (!req.effectiveStudentId) return res.status(403).json({ error: 'Forbidden' });
      const part = await db
        .select()
        .from(sessionParticipants)
        .where(
          and(
            eq(sessionParticipants.sessionId, id),
            eq(sessionParticipants.studentId, req.effectiveStudentId)
          )
        )
        .limit(1);
      if (part.length === 0) {
        return res.status(403).json({ error: 'Forbidden: You are not assigned to this session' });
      }
    }

    const [partRows, recRows, batchRow, mentorRow] = await Promise.all([
      db.select().from(sessionParticipants).where(eq(sessionParticipants.sessionId, id)),
      db.select().from(attendanceRecords).where(eq(attendanceRecords.sessionId, id)),
      session.batchId
        ? db.select().from(batches).where(eq(batches.id, session.batchId)).limit(1)
        : Promise.resolve([]),
      session.mentorId
        ? db.select().from(mentors).where(eq(mentors.id, session.mentorId)).limit(1)
        : Promise.resolve([]),
    ]);

    const studentIds = partRows.map((p) => p.studentId);
    const studentList =
      studentIds.length > 0
        ? await db.select().from(students).where(inArray(students.id, studentIds)).orderBy(students.fullName)
        : [];

    const recMap = new Map(recRows.map((r) => [r.studentId, r]));
    const markerIds = Array.from(
      new Set(recRows.map((r) => r.markedByProfileId).filter((x): x is number => Boolean(x)))
    );
    const markerProfiles =
      markerIds.length > 0
        ? await db.select({ id: profiles.id, fullName: profiles.fullName }).from(profiles).where(inArray(profiles.id, markerIds))
        : [];
    const markerMap = new Map(markerProfiles.map((p) => [p.id, p.fullName]));

    const roster =
      req.effectiveRole === 'student'
        ? studentList
            .filter((st) => st.id === req.effectiveStudentId)
            .map((st) => ({
              student: st,
              attendance: recMap.get(st.id) || null,
            }))
        : studentList.map((st) => {
            const rec = recMap.get(st.id);
            return {
              student: st,
              attendance: rec
                ? {
                    ...rec,
                    markedByName: rec.markedByProfileId
                      ? markerMap.get(rec.markedByProfileId) || 'Staff'
                      : 'System',
                  }
                : null,
            };
          });

    res.json({
      session,
      batch: batchRow[0] || null,
      mentor: mentorRow[0] || null,
      roster,
    });
  } catch (error) {
    console.error('GET /api/sessions/:id failed:', error);
    res.status(500).json({ error: 'Failed to load session details' });
  }
});

// Create Session
sessionsRouter.post('/sessions', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const {
      title,
      sessionType = 'Regular Internship Session',
      description,
      sessionDate,
      startTime,
      endTime,
      mode = 'offline',
      locationOrLink,
      batchId,
      mentorId,
      selectionMode = 'all_active',
      studentIds,
      isEligible = true,
      requireLocation = false,
      locationLat,
      locationLng,
      allowedRadiusMeters = 150,
    } = req.body || {};

    if (!title || !sessionDate || typeof title !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
      return res.status(400).json({ error: 'Session name and valid session date (YYYY-MM-DD) are required' });
    }

    const sessionMode = mode === 'online' ? 'online' : 'offline';
    const enableGeo = sessionMode === 'offline' && Boolean(requireLocation);
    let safeLat: number | null = null;
    let safeLng: number | null = null;
    let safeRadius = 150;

    if (enableGeo) {
      const latNum = Number(locationLat);
      const lngNum = Number(locationLng);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90 || !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
        return res.status(400).json({ error: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required when location verification is enabled' });
      }
      safeLat = latNum;
      safeLng = lngNum;
      const rad = Number(allowedRadiusMeters);
      safeRadius = Number.isFinite(rad) && rad >= 20 && rad <= 5000 ? Math.round(rad) : 150;
    }

    const parsedBatchId = batchId ? Number(batchId) : null;
    const effectiveMentor =
      req.effectiveRole === 'mentor'
        ? req.effectiveMentorId ?? null
        : mentorId
        ? Number(mentorId)
        : null;

    const participantIds = await resolveSessionParticipants(
      selectionMode,
      parsedBatchId,
      studentIds,
      req.effectiveRole!,
      req.effectiveMentorId
    );

    const created = await insertSessionSafe({
      title: title.trim(),
      sessionType: typeof sessionType === 'string' && sessionType.trim() ? sessionType.trim() : 'Regular Internship Session',
      description: typeof description === 'string' ? description.trim() || null : null,
      sessionDate,
      startTime: typeof startTime === 'string' && startTime ? startTime : null,
      endTime: typeof endTime === 'string' && endTime ? endTime : null,
      mode: sessionMode,
      locationOrLink: typeof locationOrLink === 'string' ? locationOrLink.trim() || null : null,
      status: 'upcoming',
      batchId: parsedBatchId,
      mentorId: effectiveMentor,
      createdByProfileId: req.trueProfile!.id,
      isEligible: Boolean(isEligible),
      requireLocation: enableGeo,
      locationLat: safeLat,
      locationLng: safeLng,
      allowedRadiusMeters: safeRadius,
    });

    if (participantIds.length > 0) {
      await db
        .insert(sessionParticipants)
        .values(participantIds.map((studentId) => ({ sessionId: created.id, studentId })))
        .onConflictDoNothing();

      const stProfiles = await db
        .select({ profileId: students.profileId })
        .from(students)
        .where(inArray(students.id, participantIds));
      for (const sp of stProfiles) {
        if (sp.profileId) {
          await createNotificationIfNotDuplicate({
            recipientProfileId: sp.profileId,
            type: 'new_session_created',
            category: 'session',
            title: 'New Session Scheduled',
            message: `${created.title} is scheduled on ${created.sessionDate}${created.startTime ? ` at ${created.startTime}` : ''}.`,
            relatedEntityType: 'session',
            relatedEntityId: created.id,
          });
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'create_session',
      entityType: 'session',
      entityId: created.id,
      summary: `Created session "${created.title}" on ${created.sessionDate} (${participantIds.length} students)`,
    });

    res.status(201).json({ ...created, assignedCount: participantIds.length });
  } catch (error) {
    console.error('POST /api/sessions failed:', error);
    res.status(500).json({ error: 'Failed to create session' });
  }
});

// Update Session
sessionsRouter.patch('/sessions/:id', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }
    const existing = await selectSessionById(id);
    if (!existing) return res.status(404).json({ error: 'Session not found' });

    if (req.effectiveRole === 'mentor') {
      const ok = await canMentorAccessSession(req.effectiveMentorId, req.trueProfile!.id, existing);
      if (!ok) return res.status(403).json({ error: 'Forbidden' });
    }

    const {
      title,
      sessionType,
      description,
      sessionDate,
      startTime,
      endTime,
      mode,
      locationOrLink,
      status,
      batchId,
      mentorId,
      studentIds,
      isEligible,
      requireLocation,
      locationLat,
      locationLng,
      allowedRadiusMeters,
    } = req.body || {};

    if (status === 'archived' && req.effectiveRole !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Only administrators can archive sessions' });
    }

    if (isArchivedSession(existing) && req.effectiveRole !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Archived sessions cannot be modified' });
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof title === 'string' && title.trim()) patch.title = title.trim();
    if (typeof sessionType === 'string' && sessionType.trim()) patch.sessionType = sessionType.trim();
    if (typeof description === 'string') patch.description = description.trim() || null;
    if (typeof sessionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) patch.sessionDate = sessionDate;
    if (typeof startTime === 'string') patch.startTime = startTime || null;
    if (typeof endTime === 'string') patch.endTime = endTime || null;
    if (mode === 'online' || mode === 'offline') {
      patch.mode = mode;
      if (mode === 'online') patch.requireLocation = false;
    }
    if (typeof locationOrLink === 'string') patch.locationOrLink = locationOrLink.trim() || null;
    if (status && ['upcoming', 'completed', 'cancelled', 'archived'].includes(status)) {
      patch.status = status;
      if (status === 'archived') {
        patch.archivedAt = new Date();
        patch.archivedByProfileId = req.trueProfile!.id;
      }
    }
    if (batchId !== undefined) patch.batchId = batchId ? Number(batchId) : null;
    if (mentorId !== undefined && req.effectiveRole === 'admin') {
      patch.mentorId = mentorId ? Number(mentorId) : null;
    }
    if (typeof isEligible === 'boolean') patch.isEligible = isEligible;

    const nextMode = (patch.mode as string | undefined) || existing.mode;
    if (typeof requireLocation === 'boolean') {
      if (requireLocation && nextMode === 'offline') {
        const latNum = Number(locationLat ?? existing.locationLat);
        const lngNum = Number(locationLng ?? existing.locationLng);
        if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90 || !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
          return res.status(400).json({ error: 'Valid geofence coordinates are required when enabling location verification' });
        }
        patch.requireLocation = true;
        patch.locationLat = latNum;
        patch.locationLng = lngNum;
      } else {
        patch.requireLocation = false;
      }
    } else if (locationLat !== undefined && locationLng !== undefined) {
      const latNum = Number(locationLat);
      const lngNum = Number(locationLng);
      if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
        patch.locationLat = latNum;
        patch.locationLng = lngNum;
      }
    }
    if (typeof allowedRadiusMeters === 'number' && allowedRadiusMeters >= 20 && allowedRadiusMeters <= 5000) {
      patch.allowedRadiusMeters = Math.round(allowedRadiusMeters);
    }

    const updated = await updateSessionSafe(id, patch);

    if (updated.status === 'cancelled' || updated.status === 'archived') {
      await db
        .update(qrTokens)
        .set({ isRevoked: true })
        .where(and(eq(qrTokens.sessionId, id), eq(qrTokens.isRevoked, false)));
    }

    if (Array.isArray(studentIds)) {
      const validIds = Array.from(
        new Set(studentIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))
      );
      await db.delete(sessionParticipants).where(eq(sessionParticipants.sessionId, id));
      if (validIds.length > 0) {
        await db
          .insert(sessionParticipants)
          .values(validIds.map((studentId) => ({ sessionId: id, studentId })))
          .onConflictDoNothing();
      }
    }

    const parts = await db
      .select({ studentId: sessionParticipants.studentId })
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, id));
    const pStudentIds = parts.map((p) => p.studentId);
    if (pStudentIds.length > 0 && (status === 'cancelled' || existing.status !== updated.status) && updated.status !== 'archived') {
      const stProfiles = await db
        .select({ profileId: students.profileId })
        .from(students)
        .where(inArray(students.id, pStudentIds));
      const notifType = updated.status === 'cancelled' ? 'session_cancelled' : 'session_updated';
      const notifTitle = updated.status === 'cancelled' ? 'Session Cancelled' : 'Session Updated';
      const notifMsg =
        updated.status === 'cancelled'
          ? `${updated.title} on ${updated.sessionDate} has been cancelled.`
          : `${updated.title} (${updated.sessionDate}) status changed to ${updated.status}.`;
      for (const sp of stProfiles) {
        if (sp.profileId) {
          await createNotificationIfNotDuplicate({
            recipientProfileId: sp.profileId,
            type: notifType,
            category: 'session',
            title: notifTitle,
            message: notifMsg,
            relatedEntityType: 'session',
            relatedEntityId: id,
          });
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action:
        updated.status === 'archived'
          ? 'archive_session'
          : updated.status === 'cancelled'
          ? 'cancel_session'
          : 'update_session',
      entityType: 'session',
      entityId: id,
      summary: `${
        updated.status === 'archived'
          ? 'Archived'
          : updated.status === 'cancelled'
          ? 'Cancelled'
          : 'Updated'
      } session "${updated.title}" (${updated.sessionDate})`,
    });

    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/sessions/:id failed:', error);
    res.status(500).json({ error: 'Failed to update session' });
  }
});

// Cancel Session safely (Admin or authorized Mentor) — preserves all attendance & audit history
sessionsRouter.post('/sessions/:id/cancel', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }
    const existing = await selectSessionById(id);
    if (!existing) return res.status(404).json({ error: 'Session not found' });

    if (req.effectiveRole === 'mentor') {
      const ok = await canMentorAccessSession(req.effectiveMentorId, req.trueProfile!.id, existing);
      if (!ok) return res.status(403).json({ error: 'Forbidden' });
    }

    if (isArchivedSession(existing)) {
      return res.status(409).json({ error: 'Archived sessions cannot be cancelled' });
    }
    if (existing.status === 'cancelled') {
      return res.status(409).json({ error: 'Session is already cancelled' });
    }

    const updated = await updateSessionSafe(id, {
      status: 'cancelled',
      updatedAt: new Date(),
    });

    await db
      .update(qrTokens)
      .set({ isRevoked: true })
      .where(and(eq(qrTokens.sessionId, id), eq(qrTokens.isRevoked, false)));

    const parts = await db
      .select({ studentId: sessionParticipants.studentId })
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, id));
    const pStudentIds = parts.map((p) => p.studentId);
    if (pStudentIds.length > 0) {
      const stProfiles = await db
        .select({ profileId: students.profileId })
        .from(students)
        .where(inArray(students.id, pStudentIds));
      for (const sp of stProfiles) {
        if (sp.profileId) {
          await createNotificationIfNotDuplicate({
            recipientProfileId: sp.profileId,
            type: 'session_cancelled',
            category: 'session',
            title: 'Session Cancelled',
            message: `${updated.title} on ${updated.sessionDate} has been cancelled.`,
            relatedEntityType: 'session',
            relatedEntityId: id,
          });
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'cancel_session',
      entityType: 'session',
      entityId: id,
      summary: `Cancelled session "${updated.title}" (${updated.sessionDate}); attendance and audit history preserved`,
    });

    res.json({ cancelled: true, historyPreserved: true, session: updated });
  } catch (error) {
    console.error('POST /api/sessions/:id/cancel failed:', error);
    res.status(500).json({ error: 'Failed to cancel session' });
  }
});

// Archive Session safely (Admin-only) — excludes from active lists while preserving all records & reports
sessionsRouter.post('/sessions/:id/archive', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }
    const existing = await selectSessionById(id);
    if (!existing) return res.status(404).json({ error: 'Session not found' });

    if (isArchivedSession(existing)) {
      return res.status(409).json({
        error: 'Session is already archived',
        alreadyArchived: true,
      });
    }

    const now = new Date();
    const updated = await updateSessionSafe(id, {
      status: 'archived',
      archivedAt: now,
      archivedByProfileId: req.trueProfile!.id,
      updatedAt: now,
    });

    await db
      .update(qrTokens)
      .set({ isRevoked: true })
      .where(and(eq(qrTokens.sessionId, id), eq(qrTokens.isRevoked, false)));

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'archive_session',
      entityType: 'session',
      entityId: id,
      summary: `Archived session "${updated.title}" (${updated.sessionDate}); attendance and audit history preserved`,
      metadata: {
        previousStatus: existing.status,
        archivedAt: now.toISOString(),
        archivedByProfileId: req.trueProfile!.id,
      },
    });

    res.json({ archived: true, historyPreserved: true, session: updated });
  } catch (error) {
    console.error('POST /api/sessions/:id/archive failed:', error);
    res.status(500).json({ error: 'Failed to archive session' });
  }
});

// Duplicate Session
sessionsRouter.post('/sessions/:id/duplicate', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }
    const src = await selectSessionById(id);
    if (!src) return res.status(404).json({ error: 'Session not found' });

    if (req.effectiveRole === 'mentor') {
      const ok = await canMentorAccessSession(req.effectiveMentorId, req.trueProfile!.id, src);
      if (!ok) return res.status(403).json({ error: 'Forbidden' });
    }

    const newDate =
      typeof req.body?.sessionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.sessionDate)
        ? req.body.sessionDate
        : src.sessionDate;

    const duplicated = await insertSessionSafe({
      title: `${src.title} (Copy)`,
      sessionType: src.sessionType,
      description: src.description,
      sessionDate: newDate,
      startTime: src.startTime,
      endTime: src.endTime,
      mode: src.mode,
      locationOrLink: src.locationOrLink,
      status: 'upcoming',
      batchId: src.batchId,
      mentorId: src.mentorId,
      createdByProfileId: req.trueProfile!.id,
      isEligible: src.isEligible,
      requireLocation: src.requireLocation,
      locationLat: src.locationLat,
      locationLng: src.locationLng,
      allowedRadiusMeters: src.allowedRadiusMeters,
    });

    const parts = await db
      .select()
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, id));
    if (parts.length > 0) {
      await db
        .insert(sessionParticipants)
        .values(parts.map((p) => ({ sessionId: duplicated.id, studentId: p.studentId })))
        .onConflictDoNothing();
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'duplicate_session',
      entityType: 'session',
      entityId: duplicated.id,
      summary: `Duplicated session "${src.title}" -> "${duplicated.title}"`,
    });

    res.status(201).json(duplicated);
  } catch (error) {
    console.error('POST /api/sessions/:id/duplicate failed:', error);
    res.status(500).json({ error: 'Failed to duplicate session' });
  }
});

// Delete Session (Admin-only; strictly blocks hard deletion if any historical records exist; no force bypass)
sessionsRouter.delete('/sessions/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }
    const src = await selectSessionById(id);
    if (!src) return res.status(404).json({ error: 'Session not found' });

    const [existingAttendance, existingAuditLogs, existingQrTokens, existingSecurityEvents] =
      await Promise.all([
        db
          .select({ id: attendanceRecords.id })
          .from(attendanceRecords)
          .where(eq(attendanceRecords.sessionId, id))
          .limit(1),
        db
          .select({ id: attendanceAuditLogs.id })
          .from(attendanceAuditLogs)
          .where(eq(attendanceAuditLogs.sessionId, id))
          .limit(1),
        db
          .select({ id: qrTokens.id })
          .from(qrTokens)
          .where(eq(qrTokens.sessionId, id))
          .limit(1),
        db
          .select({ id: securityEvents.id })
          .from(securityEvents)
          .where(eq(securityEvents.sessionId, id))
          .limit(1),
      ]);

    const hasAttendance = existingAttendance.length > 0;
    const hasAuditHistory = existingAuditLogs.length > 0;
    const hasQrHistory = existingQrTokens.length > 0;
    const hasSecurityHistory = existingSecurityEvents.length > 0;
    const isHistoricalStatus = src.status === 'completed' || isArchivedSession(src);

    if (
      hasAttendance ||
      hasAuditHistory ||
      hasQrHistory ||
      hasSecurityHistory ||
      isHistoricalStatus
    ) {
      return res.status(409).json({
        error:
          'Sessions with attendance, audit, QR, or completed/archived history cannot be permanently deleted. Cancel or archive the session instead to preserve historical records.',
        hasAttendance,
        hasAuditHistory,
        hasHistory: true,
      });
    }

    await db.delete(sessions).where(eq(sessions.id, id));

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'delete_session',
      entityType: 'session',
      entityId: id,
      summary: `Deleted empty draft session "${src.title}" (${src.sessionDate})`,
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('DELETE /api/sessions/:id failed:', error);
    res.status(500).json({ error: 'Failed to delete session' });
  }
});

// Save Manual Attendance (Single or Bulk) with Initial + Correction Audit History & Notifications
sessionsRouter.post('/sessions/:id/attendance', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }

    const session = await selectSessionById(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    if (session.status === 'cancelled' || isArchivedSession(session)) {
      return res.status(400).json({
        error: `Cannot mark attendance for ${isArchivedSession(session) ? 'an archived' : 'a cancelled'} session`,
      });
    }

    if (req.effectiveRole === 'mentor') {
      const ok = await canMentorAccessSession(req.effectiveMentorId, req.trueProfile!.id, session);
      if (!ok) return res.status(403).json({ error: 'Forbidden: Not authorized for this session' });
    }

    const { entries, reason, tzOffsetMinutes } = req.body || {};
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'Attendance entries array is required' });
    }

    const validStatuses = new Set(['present', 'absent', 'late', 'excused', 'leave']);
    const assignedRows = await db
      .select({ studentId: sessionParticipants.studentId })
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, sessionId));
    const assignedSet = new Set(assignedRows.map((a) => a.studentId));

    const existingRecs = await db
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.sessionId, sessionId));
    const existingMap = new Map(existingRecs.map((r) => [r.studentId, r]));

    const policy = await getPolicySettings();
    const now = new Date();
    const touchedStudentIds: number[] = [];
    const finalStatusByStudent = new Map<number, { status: string; lateMinutes: number; prevStatus: string | null }>();

    for (const entry of entries) {
      const studentId = Number(entry?.studentId);
      let status = String(entry?.status || '').toLowerCase();
      if (!Number.isInteger(studentId) || !assignedSet.has(studentId)) {
        return res.status(400).json({
          error: `Student #${entry?.studentId} is not assigned to this session`,
        });
      }
      if (!validStatuses.has(status)) {
        return res.status(400).json({ error: `Invalid attendance status: ${entry?.status}` });
      }

      const prev = existingMap.get(studentId);
      const entryReason =
        typeof entry?.reason === 'string' && entry.reason.trim()
          ? entry.reason.trim()
          : typeof reason === 'string' && reason.trim()
          ? reason.trim()
          : '';

      if (prev && prev.status !== status && !entryReason) {
        return res.status(400).json({
          error: 'Please provide a reason when modifying an existing attendance record.',
        });
      }

      let checkInTime: Date | null = prev?.checkInTime ?? null;
      let lateMinutes = prev?.lateMinutes ?? 0;

      if (status === 'present' || status === 'late') {
        if (!checkInTime) checkInTime = now;
        const computedLate = computeLateMinutes(
          session.sessionDate,
          session.startTime,
          checkInTime,
          typeof tzOffsetMinutes === 'number' ? tzOffsetMinutes : undefined
        );
        if (typeof entry?.lateMinutes === 'number' && entry.lateMinutes >= 0) {
          lateMinutes = Math.round(entry.lateMinutes);
        } else if (status === 'late') {
          lateMinutes = computedLate > 0 ? computedLate : Math.max(1, policy.lateGraceMinutes + 1);
        } else {
          lateMinutes = computedLate > policy.lateGraceMinutes && !prev ? computedLate : 0;
          if (!prev && computedLate > policy.lateGraceMinutes && entry?.autoDetectLate !== false) {
            status = 'late';
          }
        }
      } else {
        checkInTime = null;
        lateMinutes = 0;
      }

      const remarks = typeof entry?.remarks === 'string' ? entry.remarks.trim() || null : prev?.remarks ?? null;

      const upserted = await db
        .insert(attendanceRecords)
        .values({
          sessionId,
          studentId,
          status,
          checkInTime,
          lateMinutes,
          remarks,
          markedByProfileId: req.trueProfile!.id,
          markMethod: 'manual',
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [attendanceRecords.sessionId, attendanceRecords.studentId],
          set: {
            status,
            checkInTime,
            lateMinutes,
            remarks,
            markedByProfileId: req.trueProfile!.id,
            markMethod: 'manual',
            updatedAt: now,
          },
        })
        .returning();

      const saved = upserted[0];
      touchedStudentIds.push(studentId);
      finalStatusByStudent.set(studentId, {
        status,
        lateMinutes,
        prevStatus: prev ? prev.status : null,
      });

      // Log both initial creation and subsequent modifications
      if (!prev) {
        await db.insert(attendanceAuditLogs).values({
          attendanceRecordId: saved.id,
          sessionId,
          studentId,
          previousStatus: null,
          newStatus: status,
          changedByProfileId: req.trueProfile!.id,
          reason: entryReason || 'Initial manual attendance recorded',
          source: 'manual',
        });
      } else if (prev.status !== status) {
        await db.insert(attendanceAuditLogs).values({
          attendanceRecordId: saved.id,
          sessionId,
          studentId,
          previousStatus: prev.status,
          newStatus: status,
          changedByProfileId: req.trueProfile!.id,
          reason: entryReason,
          source: 'manual',
        });
      }
    }

    const stProfiles = await db
      .select({ id: students.id, profileId: students.profileId })
      .from(students)
      .where(inArray(students.id, touchedStudentIds));

    for (const sp of stProfiles) {
      if (!sp.profileId) continue;
      const outcome = finalStatusByStudent.get(sp.id);
      if (!outcome) continue;

      if (outcome.prevStatus && outcome.prevStatus !== outcome.status) {
        await createNotificationIfNotDuplicate({
          recipientProfileId: sp.profileId,
          type: 'attendance_correction',
          category: 'attendance',
          title: 'Attendance Record Updated',
          message: `Your attendance for ${session.title} (${session.sessionDate}) was updated from ${outcome.prevStatus.toUpperCase()} to ${outcome.status.toUpperCase()}.`,
          relatedEntityType: 'session',
          relatedEntityId: sessionId,
        });
      } else if (!outcome.prevStatus) {
        if (outcome.status === 'absent') {
          await createNotificationIfNotDuplicate({
            recipientProfileId: sp.profileId,
            type: 'student_marked_absent',
            category: 'attendance',
            title: 'Marked Absent',
            message: `You were marked ABSENT for ${session.title} on ${session.sessionDate}.`,
            relatedEntityType: 'session',
            relatedEntityId: sessionId,
            alertKey: `absent:session_${sessionId}:student_${sp.id}`,
          });
        } else if (outcome.status === 'late') {
          await createNotificationIfNotDuplicate({
            recipientProfileId: sp.profileId,
            type: 'student_marked_late',
            category: 'attendance',
            title: 'Late Arrival Recorded',
            message: `You were marked LATE (${outcome.lateMinutes} min) for ${session.title} on ${session.sessionDate}.`,
            relatedEntityType: 'session',
            relatedEntityId: sessionId,
            alertKey: `late:session_${sessionId}:student_${sp.id}`,
          });
        } else {
          await createNotificationIfNotDuplicate({
            recipientProfileId: sp.profileId,
            type: 'attendance_recorded',
            category: 'attendance',
            title: 'Attendance Recorded',
            message: `Your attendance for ${session.title} (${session.sessionDate}) was marked as ${outcome.status.toUpperCase()}.`,
            relatedEntityType: 'session',
            relatedEntityId: sessionId,
          });
        }
      }
    }

    await evaluateLowAttendanceAlertsForStudents(touchedStudentIds);

    res.json({ savedCount: touchedStudentIds.length });
  } catch (error) {
    console.error('POST /api/sessions/:id/attendance failed:', error);
    res.status(500).json({ error: 'Failed to save attendance records' });
  }
});

// Generate / Rotate QR Code Token for a Session (Mentor/Admin)
sessionsRouter.post('/sessions/:id/qr', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }

    const session = await selectSessionById(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    if (session.status === 'cancelled' || isArchivedSession(session)) {
      return res.status(400).json({
        error: `Cannot generate QR code for ${isArchivedSession(session) ? 'an archived' : 'a cancelled'} session`,
      });
    }

    if (req.effectiveRole === 'mentor') {
      const ok = await canMentorAccessSession(req.effectiveMentorId, req.trueProfile!.id, session);
      if (!ok) return res.status(403).json({ error: 'Forbidden' });
    }

    const policy = await getPolicySettings();
    const requestedTtl = Number(req.body?.ttlSeconds);
    const ttlSeconds =
      Number.isFinite(requestedTtl) && requestedTtl >= 15 && requestedTtl <= 3600
        ? Math.round(requestedTtl)
        : policy.qrExpirySeconds || 45;

    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const expUnix = Math.floor(expiresAt.getTime() / 1000);
    const nonce = crypto.randomBytes(12).toString('hex');
    const rawToken = signQrPayload(sessionId, nonce, expUnix);
    const tokenHash = hashToken(rawToken);

    await db
      .update(qrTokens)
      .set({ isRevoked: true })
      .where(and(eq(qrTokens.sessionId, sessionId), eq(qrTokens.isRevoked, false)));

    await db.insert(qrTokens).values({
      sessionId,
      tokenHash,
      createdByProfileId: req.trueProfile!.id,
      expiresAt,
      isRevoked: false,
    });

    const telemetry = await getSessionQrTelemetry(sessionId);

    res.json({
      token: rawToken,
      sessionId,
      sessionTitle: session.title,
      requireLocation: session.requireLocation,
      allowedRadiusMeters: session.allowedRadiusMeters,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds,
      ...telemetry,
    });
  } catch (error) {
    console.error('POST /api/sessions/:id/qr failed:', error);
    res.status(500).json({ error: 'Failed to generate QR attendance token' });
  }
});

// Live QR Check-in Telemetry Polling (Mentor/Admin)
sessionsRouter.get('/sessions/:id/qr/status', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }

    const session = await selectSessionById(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    if (req.effectiveRole === 'mentor') {
      const ok = await canMentorAccessSession(req.effectiveMentorId, req.trueProfile!.id, session);
      if (!ok) return res.status(403).json({ error: 'Forbidden' });
    }

    const telemetry = await getSessionQrTelemetry(sessionId);
    res.json({
      sessionId,
      requireLocation: session.requireLocation,
      allowedRadiusMeters: session.allowedRadiusMeters,
      ...telemetry,
    });
  } catch (error) {
    console.error('GET /api/sessions/:id/qr/status failed:', error);
    res.status(500).json({ error: 'Failed to load QR telemetry' });
  }
});

// Scan QR Code (Authenticated Student) with Security Logging & Optional Geofence Verification
sessionsRouter.post('/qr/scan', requireAuth, async (req: AuthRequest, res) => {
  const clientIp = req.ip || null;
  try {
    if (req.effectiveRole !== 'student' || !req.effectiveStudentId) {
      return res.status(403).json({
        error: 'Only authenticated students can check in via QR code',
      });
    }

    const studentId = req.effectiveStudentId;
    const { token, tzOffsetMinutes, lat, lng } = req.body || {};
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'QR token is required' });
    }

    let extractedToken = token.trim();
    if (extractedToken.startsWith('{')) {
      try {
        const parsed = JSON.parse(extractedToken);
        if (typeof parsed?.token === 'string') extractedToken = parsed.token.trim();
      } catch {
        // Ignore parse failure
      }
    }

    const verified = verifyQrSignature(extractedToken);
    if (!verified) {
      await logSecurityEvent({
        eventType: 'qr_invalid',
        severity: 'high',
        profileId: req.trueProfile!.id,
        studentId,
        details: 'Attempted scan with invalid or tampered QR signature',
        ipAddress: clientIp,
      });
      return res.status(400).json({ error: 'Invalid or tampered QR code' });
    }

    const nowUnix = Math.floor(Date.now() / 1000);
    if (verified.expUnix < nowUnix) {
      await logSecurityEvent({
        eventType: 'qr_expired',
        severity: 'low',
        profileId: req.trueProfile!.id,
        studentId,
        sessionId: verified.sessionId,
        details: `Scanned expired QR token for session #${verified.sessionId}`,
        ipAddress: clientIp,
      });
      return res.status(410).json({ error: 'This QR code has expired. Scan the latest rotating code from your mentor.' });
    }

    const tokenHash = hashToken(extractedToken);
    const dbTokenRows = await db
      .select()
      .from(qrTokens)
      .where(eq(qrTokens.tokenHash, tokenHash))
      .limit(1);

    if (dbTokenRows.length === 0) {
      await logSecurityEvent({
        eventType: 'qr_unknown',
        severity: 'medium',
        profileId: req.trueProfile!.id,
        studentId,
        sessionId: verified.sessionId,
        details: `Unrecognized QR token hash for session #${verified.sessionId}`,
        ipAddress: clientIp,
      });
      return res.status(404).json({ error: 'QR code not recognized' });
    }

    const dbToken = dbTokenRows[0];
    if (dbToken.isRevoked) {
      await logSecurityEvent({
        eventType: 'qr_revoked',
        severity: 'medium',
        profileId: req.trueProfile!.id,
        studentId,
        sessionId: dbToken.sessionId,
        details: `Scanned rotated/revoked QR code for session #${dbToken.sessionId}`,
        ipAddress: clientIp,
      });
      return res.status(410).json({ error: 'This QR code was rotated and is no longer valid. Scan the live QR screen.' });
    }
    if (dbToken.expiresAt.getTime() < Date.now()) {
      await logSecurityEvent({
        eventType: 'qr_expired',
        severity: 'low',
        profileId: req.trueProfile!.id,
        studentId,
        sessionId: dbToken.sessionId,
        details: `Scanned expired QR token for session #${dbToken.sessionId}`,
        ipAddress: clientIp,
      });
      return res.status(410).json({ error: 'This QR code has expired' });
    }

    const session = await selectSessionById(dbToken.sessionId);
    if (!session || session.status === 'cancelled' || isArchivedSession(session)) {
      return res.status(400).json({ error: 'Session is unavailable, cancelled, or archived' });
    }

    const assigned = await db
      .select()
      .from(sessionParticipants)
      .where(
        and(
          eq(sessionParticipants.sessionId, session.id),
          eq(sessionParticipants.studentId, studentId)
        )
      )
      .limit(1);

    if (assigned.length === 0) {
      await logSecurityEvent({
        eventType: 'qr_unassigned',
        severity: 'medium',
        profileId: req.trueProfile!.id,
        studentId,
        sessionId: session.id,
        details: `Unassigned student attempted QR check-in for session "${session.title}"`,
        ipAddress: clientIp,
      });
      return res.status(403).json({
        error: 'You are not assigned to this session',
      });
    }

    const existing = await db
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.sessionId, session.id),
          eq(attendanceRecords.studentId, studentId)
        )
      )
      .limit(1);

    if (existing.length > 0 && (existing[0].status === 'present' || existing[0].status === 'late')) {
      await logSecurityEvent({
        eventType: 'qr_duplicate_attempt',
        severity: 'low',
        profileId: req.trueProfile!.id,
        studentId,
        sessionId: session.id,
        details: `Duplicate QR scan blocked for session "${session.title}" (already ${existing[0].status})`,
        ipAddress: clientIp,
      });
      return res.status(409).json({
        error: `Attendance already recorded as ${existing[0].status.toUpperCase()} for this session`,
      });
    }

    // Optional Location Verification for Offline Sessions
    let checkInLat: number | null = null;
    let checkInLng: number | null = null;
    let distanceMeters: number | null = null;

    if (session.requireLocation && session.locationLat != null && session.locationLng != null) {
      const latNum = Number(lat);
      const lngNum = Number(lng);
      if (
        lat === undefined ||
        lng === undefined ||
        !Number.isFinite(latNum) ||
        !Number.isFinite(lngNum) ||
        latNum < -90 ||
        latNum > 90 ||
        lngNum < -180 ||
        lngNum > 180
      ) {
        await logSecurityEvent({
          eventType: 'qr_location_denied',
          severity: 'medium',
          profileId: req.trueProfile!.id,
          studentId,
          sessionId: session.id,
          details: `Location permission missing/denied for geofenced session "${session.title}"`,
          ipAddress: clientIp,
        });
        return res.status(400).json({
          requiresLocation: true,
          error:
            'This offline session requires location verification. Enable browser location permissions and retry, or ask your mentor for manual attendance marking.',
        });
      }

      distanceMeters = calculateDistanceMeters(
        latNum,
        lngNum,
        session.locationLat,
        session.locationLng
      );
      if (distanceMeters > session.allowedRadiusMeters) {
        await logSecurityEvent({
          eventType: 'qr_out_of_range',
          severity: 'high',
          profileId: req.trueProfile!.id,
          studentId,
          sessionId: session.id,
          details: `QR check-in blocked ${distanceMeters}m from "${session.title}" (allowed ${session.allowedRadiusMeters}m)`,
          ipAddress: clientIp,
        });
        return res.status(403).json({
          outOfRange: true,
          distanceMeters,
          allowedRadiusMeters: session.allowedRadiusMeters,
          error: `Check-in blocked: You are ${distanceMeters}m away from the session venue (allowed radius: ${session.allowedRadiusMeters}m). Ask your mentor for authorized manual check-in if needed.`,
        });
      }
      checkInLat = latNum;
      checkInLng = lngNum;
    }

    const policy = await getPolicySettings();
    const checkInTime = new Date();
    const lateMinutes = computeLateMinutes(
      session.sessionDate,
      session.startTime,
      checkInTime,
      typeof tzOffsetMinutes === 'number' ? tzOffsetMinutes : undefined
    );
    const status = lateMinutes > policy.lateGraceMinutes ? 'late' : 'present';

    const remarksText =
      lateMinutes > 0
        ? `QR check-in (${lateMinutes} min after scheduled start)${distanceMeters !== null ? ` · ${distanceMeters}m verified` : ''}`
        : `QR check-in${distanceMeters !== null ? ` · ${distanceMeters}m verified` : ''}`;

    const saved = await db
      .insert(attendanceRecords)
      .values({
        sessionId: session.id,
        studentId,
        status,
        checkInTime,
        lateMinutes,
        remarks: remarksText,
        markedByProfileId: req.trueProfile!.id,
        markMethod: 'qr',
        checkInLat,
        checkInLng,
        distanceMeters,
        updatedAt: checkInTime,
      })
      .onConflictDoUpdate({
        target: [attendanceRecords.sessionId, attendanceRecords.studentId],
        set: {
          status,
          checkInTime,
          lateMinutes,
          remarks: remarksText,
          markedByProfileId: req.trueProfile!.id,
          markMethod: 'qr',
          checkInLat,
          checkInLng,
          distanceMeters,
          updatedAt: checkInTime,
        },
      })
      .returning();

    await db.insert(attendanceAuditLogs).values({
      attendanceRecordId: saved[0].id,
      sessionId: session.id,
      studentId,
      previousStatus: existing.length > 0 ? existing[0].status : null,
      newStatus: status,
      changedByProfileId: req.trueProfile!.id,
      reason: 'Student QR code check-in scan',
      source: 'qr',
    });

    await createNotificationIfNotDuplicate({
      recipientProfileId: req.trueProfile!.id,
      type: status === 'late' ? 'student_marked_late' : 'attendance_recorded',
      category: 'attendance',
      title: status === 'late' ? 'QR Check-In (Late)' : 'QR Attendance Verified',
      message: `Checked in to ${session.title} (${status.toUpperCase()}${lateMinutes > 0 ? `, ${lateMinutes}m late` : ''}).`,
      relatedEntityType: 'session',
      relatedEntityId: session.id,
    });

    await evaluateLowAttendanceAlertsForStudents([studentId]);

    res.json({
      record: saved[0],
      session,
      status,
      lateMinutes,
      distanceMeters,
    });
  } catch (error) {
    console.error('POST /api/qr/scan failed:', error);
    res.status(500).json({ error: 'Failed to process QR check-in' });
  }
});

// Attendance Audit History
sessionsRouter.get('/attendance/audit', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    let logs = await db
      .select()
      .from(attendanceAuditLogs)
      .orderBy(desc(attendanceAuditLogs.changedAt))
      .limit(200);

    if (req.effectiveRole === 'mentor') {
      const allowedSessionIds = new Set(
        await getAuthorizedSessionIdsForMentor(req.effectiveMentorId, req.trueProfile!.id)
      );
      logs = logs.filter((l) => allowedSessionIds.has(l.sessionId));
    }

    if (logs.length === 0) return res.json([]);

    const [allStudents, allSessions, allProfiles] = await Promise.all([
      db.select().from(students),
      selectAllSessionsOrdered(),
      db.select({ id: profiles.id, fullName: profiles.fullName, role: profiles.role }).from(profiles),
    ]);

    const studentMap = new Map(allStudents.map((s) => [s.id, s]));
    const sessionMap = new Map(allSessions.map((s) => [s.id, s]));
    const profileMap = new Map(allProfiles.map((p) => [p.id, p]));

    const enriched = logs.map((l) => ({
      ...l,
      studentName: studentMap.get(l.studentId)?.fullName || 'Unknown',
      studentCode: studentMap.get(l.studentId)?.studentCode || '',
      sessionTitle: sessionMap.get(l.sessionId)?.title || 'Session',
      sessionDate: sessionMap.get(l.sessionId)?.sessionDate || '',
      changedByName: profileMap.get(l.changedByProfileId)?.fullName || 'Staff',
      changedByRole: profileMap.get(l.changedByProfileId)?.role || 'mentor',
    }));

    res.json(enriched);
  } catch (error) {
    console.error('GET /api/attendance/audit failed:', error);
    res.status(500).json({ error: 'Failed to load attendance correction history' });
  }
});

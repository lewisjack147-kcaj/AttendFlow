import { Router } from 'express';
import { eq, desc, inArray, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  profiles,
  students,
  mentors,
  batches,
  batchStudents,
  batchMentors,
  sessions,
  sessionParticipants,
  attendanceRecords,
  attendanceAuditLogs,
  leaveRequests,
  notifications,
  systemSettings,
  adminActivityLogs,
  securityEvents,
} from '../db/schema.ts';
import {
  AuthRequest,
  requireAuth,
  requireRole,
  getAuthorizedBatchIdsForMentor,
  getAuthorizedStudentIdsForMentor,
  getAuthorizedSessionIdsForMentor,
} from './auth.ts';
import {
  getPolicySettings,
  computeAttendanceSummaryFromRows,
  generateSmartInsights,
} from './attendance-utils.ts';
import { logAdminActivity } from './audit-security.ts';
import {
  isArchivedSession,
  selectAllSessionsOrdered,
  selectSessionsByIds,
} from './session-archive-utils.ts';

export const adminRouter = Router();

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

adminRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const trueProfile = req.trueProfile!;
    const policy = await getPolicySettings();

    const [unreadList, studentRow, mentorRow] = await Promise.all([
      db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.recipientProfileId, trueProfile.id),
            eq(notifications.isRead, false)
          )
        ),
      req.effectiveStudentId
        ? db.select().from(students).where(eq(students.id, req.effectiveStudentId)).limit(1)
        : Promise.resolve([]),
      req.effectiveMentorId
        ? db.select().from(mentors).where(eq(mentors.id, req.effectiveMentorId)).limit(1)
        : Promise.resolve([]),
    ]);

    let previewOptions: {
      mentors: Array<{ id: number; fullName: string; mentorCode: string }>;
      students: Array<{ id: number; fullName: string; studentCode: string }>;
    } | null = null;

    if (trueProfile.role === 'admin') {
      const [allMentors, allStudents] = await Promise.all([
        db
          .select({ id: mentors.id, fullName: mentors.fullName, mentorCode: mentors.mentorCode })
          .from(mentors)
          .orderBy(mentors.fullName),
        db
          .select({ id: students.id, fullName: students.fullName, studentCode: students.studentCode })
          .from(students)
          .orderBy(students.fullName),
      ]);
      previewOptions = { mentors: allMentors, students: allStudents };
    }

    res.json({
      profile: trueProfile,
      effectiveRole: req.effectiveRole,
      effectiveMentorId: req.effectiveMentorId ?? null,
      effectiveStudentId: req.effectiveStudentId ?? null,
      isPreviewMode: Boolean(req.isPreviewMode),
      studentRecord: studentRow[0] || null,
      mentorRecord: mentorRow[0] || null,
      policy,
      unreadNotifications: unreadList.length,
      previewOptions,
    });
  } catch (error) {
    console.error('GET /api/me failed:', error);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

adminRouter.patch('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const trueProfile = req.trueProfile!;
    const { fullName, phone, collegeName, course, avatarUrl } = req.body || {};

    if (typeof fullName === 'string' && fullName.trim().length > 1) {
      await db
        .update(profiles)
        .set({
          fullName: fullName.trim(),
          avatarUrl:
            typeof avatarUrl === 'string' && avatarUrl.trim()
              ? avatarUrl.trim()
              : trueProfile.avatarUrl,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, trueProfile.id));
    }

    if (req.effectiveRole === 'student' && req.effectiveStudentId) {
      await db
        .update(students)
        .set({
          ...(typeof fullName === 'string' && fullName.trim() ? { fullName: fullName.trim() } : {}),
          ...(typeof phone === 'string' ? { phone: phone.trim() } : {}),
          ...(typeof collegeName === 'string' ? { collegeName: collegeName.trim() } : {}),
          ...(typeof course === 'string' ? { course: course.trim() } : {}),
        })
        .where(eq(students.id, req.effectiveStudentId));
    } else if (req.effectiveRole === 'mentor' && req.effectiveMentorId) {
      await db
        .update(mentors)
        .set({
          ...(typeof fullName === 'string' && fullName.trim() ? { fullName: fullName.trim() } : {}),
          ...(typeof phone === 'string' ? { phone: phone.trim() } : {}),
        })
        .where(eq(mentors.id, req.effectiveMentorId));
    }

    const updated = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, trueProfile.id))
      .limit(1);
    res.json({ profile: updated[0] });
  } catch (error) {
    console.error('PATCH /api/me failed:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// Settings
adminRouter.get('/settings', requireAuth, async (_req, res) => {
  try {
    const policy = await getPolicySettings();
    res.json(policy);
  } catch (error) {
    console.error('GET /api/settings failed:', error);
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

adminRouter.patch('/settings', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const {
      lowAttendanceThreshold,
      warningThreshold,
      goodThreshold,
      lateGraceMinutes,
      includeExcusedInDenominator,
      includeLeaveInDenominator,
      qrExpirySeconds,
    } = req.body || {};

    await getPolicySettings();

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof lowAttendanceThreshold === 'number' && lowAttendanceThreshold >= 10 && lowAttendanceThreshold <= 100) {
      patch.lowAttendanceThreshold = Math.round(lowAttendanceThreshold);
    }
    if (typeof warningThreshold === 'number' && warningThreshold >= 10 && warningThreshold <= 100) {
      patch.warningThreshold = Math.round(warningThreshold);
    }
    if (typeof goodThreshold === 'number' && goodThreshold >= 10 && goodThreshold <= 100) {
      patch.goodThreshold = Math.round(goodThreshold);
    }
    if (typeof lateGraceMinutes === 'number' && lateGraceMinutes >= 0 && lateGraceMinutes <= 120) {
      patch.lateGraceMinutes = Math.round(lateGraceMinutes);
    }
    if (typeof includeExcusedInDenominator === 'boolean') {
      patch.includeExcusedInDenominator = includeExcusedInDenominator;
    }
    if (typeof includeLeaveInDenominator === 'boolean') {
      patch.includeLeaveInDenominator = includeLeaveInDenominator;
    }
    if (typeof qrExpirySeconds === 'number' && qrExpirySeconds >= 15 && qrExpirySeconds <= 3600) {
      patch.qrExpirySeconds = Math.round(qrExpirySeconds);
    }

    const updated = await db
      .update(systemSettings)
      .set(patch)
      .where(eq(systemSettings.key, 'default'))
      .returning();

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'update_settings',
      entityType: 'system_settings',
      entityId: updated[0]?.id ?? null,
      summary: 'Updated attendance policy & QR configuration settings',
      metadata: patch,
    });

    res.json(updated[0]);
  } catch (error) {
    console.error('PATCH /api/settings failed:', error);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// Profiles management (Admin)
adminRouter.get('/profiles', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const list = await db.select().from(profiles).orderBy(desc(profiles.createdAt));
    res.json(list);
  } catch (error) {
    console.error('GET /api/profiles failed:', error);
    res.status(500).json({ error: 'Failed to load user profiles' });
  }
});

adminRouter.patch('/profiles/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid profile ID' });
    }
    const { role, isActive } = req.body || {};

    if (req.trueProfile!.id === id && isActive === false) {
      return res.status(400).json({ error: 'You cannot deactivate your own admin account' });
    }
    if (req.trueProfile!.id === id && role && role !== 'admin') {
      return res.status(400).json({ error: 'You cannot remove your own admin role' });
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (role && ['admin', 'mentor', 'student'].includes(role)) {
      patch.role = role;
    }
    if (typeof isActive === 'boolean') {
      patch.isActive = isActive;
    }

    const updated = await db
      .update(profiles)
      .set(patch)
      .where(eq(profiles.id, id))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    if (typeof isActive === 'boolean') {
      await db.update(students).set({ isActive }).where(eq(students.profileId, id));
      await db.update(mentors).set({ isActive }).where(eq(mentors.profileId, id));
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'update_profile_access',
      entityType: 'profile',
      entityId: id,
      summary: `Updated account access for ${updated[0].email} (${role ? `role=${role}` : ''}${typeof isActive === 'boolean' ? ` active=${isActive}` : ''})`,
    });

    res.json(updated[0]);
  } catch (error) {
    console.error('PATCH /api/profiles/:id failed:', error);
    res.status(500).json({ error: 'Failed to update user profile' });
  }
});

// Students
adminRouter.get('/students', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const policy = await getPolicySettings();
    let studentRows = await db.select().from(students).orderBy(desc(students.createdAt));

    if (req.effectiveRole === 'mentor') {
      if (!req.effectiveMentorId) return res.json([]);
      const allowedIds = await getAuthorizedStudentIdsForMentor(req.effectiveMentorId);
      const allowedSet = new Set(allowedIds);
      studentRows = studentRows.filter((s) => allowedSet.has(s.id));
    }

    if (studentRows.length === 0) return res.json([]);

    const sIds = studentRows.map((s) => s.id);
    const [bsRows, allBatches, partRows, allSessions, recRows] = await Promise.all([
      db.select().from(batchStudents).where(inArray(batchStudents.studentId, sIds)),
      db.select().from(batches),
      db.select().from(sessionParticipants).where(inArray(sessionParticipants.studentId, sIds)),
      selectAllSessionsOrdered(),
      db.select().from(attendanceRecords).where(inArray(attendanceRecords.studentId, sIds)),
    ]);

    const batchMap = new Map(allBatches.map((b) => [b.id, b]));
    const sessionMap = new Map(allSessions.map((s) => [s.id, s]));

    const enriched = studentRows.map((st) => {
      const myBatches = bsRows
        .filter((bs) => bs.studentId === st.id)
        .map((bs) => batchMap.get(bs.batchId))
        .filter((b): b is NonNullable<typeof b> => Boolean(b));

      const mySessionIds = partRows
        .filter((p) => p.studentId === st.id)
        .map((p) => p.sessionId);
      const mySessions = mySessionIds
        .map((id) => sessionMap.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      const myRecords = recRows.filter((r) => r.studentId === st.id);

      const summary = computeAttendanceSummaryFromRows(st.id, mySessions, myRecords, policy);

      return {
        ...st,
        batches: myBatches,
        attendanceSummary: summary,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('GET /api/students failed:', error);
    res.status(500).json({ error: 'Failed to load students' });
  }
});

adminRouter.get('/students/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid student ID' });
    }

    if (req.effectiveRole === 'student' && req.effectiveStudentId !== id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (req.effectiveRole === 'mentor') {
      const allowed = req.effectiveMentorId
        ? await getAuthorizedStudentIdsForMentor(req.effectiveMentorId)
        : [];
      if (!allowed.includes(id)) {
        return res.status(403).json({ error: 'Forbidden: Student is not in your assigned batches' });
      }
    }

    const stList = await db.select().from(students).where(eq(students.id, id)).limit(1);
    if (stList.length === 0) return res.status(404).json({ error: 'Student not found' });
    const student = stList[0];

    const policy = await getPolicySettings();
    const [bsRows, allBatches, partRows, recRows, leaveRows] = await Promise.all([
      db.select().from(batchStudents).where(eq(batchStudents.studentId, id)),
      db.select().from(batches),
      db.select().from(sessionParticipants).where(eq(sessionParticipants.studentId, id)),
      db.select().from(attendanceRecords).where(eq(attendanceRecords.studentId, id)),
      db.select().from(leaveRequests).where(eq(leaveRequests.studentId, id)).orderBy(desc(leaveRequests.createdAt)),
    ]);

    const sIds = partRows.map((p) => p.sessionId);
    const sessionRows = await selectSessionsByIds(sIds);

    const batchMap = new Map(allBatches.map((b) => [b.id, b]));
    const recMap = new Map(recRows.map((r) => [r.sessionId, r]));

    const history = sessionRows.map((s) => {
      const rec = recMap.get(s.id) || null;
      return {
        session: s,
        attendance: rec,
      };
    });

    const summary = computeAttendanceSummaryFromRows(id, sessionRows, recRows, policy);

    res.json({
      student,
      batches: bsRows
        .map((bs) => batchMap.get(bs.batchId))
        .filter((b): b is NonNullable<typeof b> => Boolean(b)),
      summary,
      history,
      leaveRequests: leaveRows,
      policy,
    });
  } catch (error) {
    console.error('GET /api/students/:id failed:', error);
    res.status(500).json({ error: 'Failed to load student profile' });
  }
});

adminRouter.post('/students', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const {
      studentCode,
      fullName,
      email,
      phone,
      collegeName,
      course,
      photoUrl,
      batchIds,
      isActive = true,
    } = req.body || {};

    if (!fullName || !email || typeof fullName !== 'string' || typeof email !== 'string') {
      return res.status(400).json({ error: 'Full name and email are required' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const code =
      typeof studentCode === 'string' && studentCode.trim()
        ? studentCode.trim().toUpperCase()
        : `INT-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

    const existingEmail = await db
      .select()
      .from(students)
      .where(eq(students.email, normalizedEmail))
      .limit(1);
    if (existingEmail.length > 0) {
      return res.status(409).json({ error: 'A student with this email already exists' });
    }

    const existingCode = await db
      .select()
      .from(students)
      .where(eq(students.studentCode, code))
      .limit(1);
    if (existingCode.length > 0) {
      return res.status(409).json({ error: 'Student ID already exists' });
    }

    const linkedProfile = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, normalizedEmail))
      .limit(1);

    const inserted = await db
      .insert(students)
      .values({
        profileId: linkedProfile[0]?.id ?? null,
        studentCode: code,
        fullName: fullName.trim(),
        email: normalizedEmail,
        phone: typeof phone === 'string' ? phone.trim() : null,
        collegeName: typeof collegeName === 'string' ? collegeName.trim() : null,
        course: typeof course === 'string' ? course.trim() : null,
        photoUrl: typeof photoUrl === 'string' && photoUrl.trim() ? photoUrl.trim() : null,
        isActive: Boolean(isActive),
      })
      .returning();

    const created = inserted[0];

    if (Array.isArray(batchIds) && batchIds.length > 0) {
      for (const bId of batchIds) {
        const parsed = Number(bId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchStudents)
            .values({ batchId: parsed, studentId: created.id })
            .onConflictDoNothing();
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'create_student',
      entityType: 'student',
      entityId: created.id,
      summary: `Created student ${created.fullName} (${created.studentCode})`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('POST /api/students failed:', error);
    res.status(500).json({ error: 'Failed to create student' });
  }
});

// Bulk Import Students (Dry-run Validation + Transactional Save)
adminRouter.post('/students/import', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const { rows, dryRun = false, skipInvalid = false } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'Upload rows array cannot be empty' });
    }
    if (rows.length > 1000) {
      return res.status(400).json({ error: 'Maximum 1,000 rows per import batch' });
    }

    const [existingStudents, existingBatches, existingProfiles] = await Promise.all([
      db.select({ email: students.email, studentCode: students.studentCode }).from(students),
      db.select().from(batches),
      db.select({ id: profiles.id, email: profiles.email }).from(profiles),
    ]);

    const existingEmails = new Set(existingStudents.map((s) => s.email.toLowerCase()));
    const existingCodes = new Set(existingStudents.map((s) => s.studentCode.toUpperCase()));
    const batchByCode = new Map(existingBatches.map((b) => [b.code.toUpperCase(), b]));
    const batchByName = new Map(existingBatches.map((b) => [b.name.toLowerCase(), b]));
    const profileByEmail = new Map(existingProfiles.map((p) => [p.email.toLowerCase(), p.id]));

    const seenEmails = new Set<string>();
    const seenCodes = new Set<string>();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const baseStamp = Date.now().toString().slice(-5);

    const evaluated = rows.map((raw: any, index: number) => {
      const rowNumber = index + 1;
      const fullName = String(raw?.fullName || raw?.name || '').trim();
      const email = String(raw?.email || '').trim().toLowerCase();
      const rawCode = String(raw?.studentCode || raw?.studentId || raw?.code || '')
        .trim()
        .toUpperCase();
      const studentCode = rawCode || `INT-${new Date().getFullYear()}-${baseStamp}${String(rowNumber).padStart(3, '0')}`;
      const phone = String(raw?.phone || '').trim() || null;
      const collegeName = String(raw?.collegeName || raw?.college || '').trim() || null;
      const course = String(raw?.course || '').trim() || null;
      const batchRef = String(raw?.batchCode || raw?.batch || '').trim();
      const isActive =
        raw?.isActive === undefined
          ? true
          : typeof raw.isActive === 'boolean'
          ? raw.isActive
          : !['false', 'inactive', '0', 'no'].includes(String(raw.isActive).toLowerCase());

      const errors: string[] = [];
      if (!fullName || fullName.length < 2) errors.push('Full Name is required (min 2 chars)');
      if (!email || !emailRegex.test(email)) errors.push('Valid Email address is required');
      if (email && existingEmails.has(email)) errors.push('Email already exists in database');
      if (email && seenEmails.has(email)) errors.push('Duplicate email within import file');
      if (existingCodes.has(studentCode)) errors.push(`Student ID ${studentCode} already exists`);
      if (seenCodes.has(studentCode)) errors.push(`Duplicate Student ID ${studentCode} in file`);

      let matchedBatchId: number | null = null;
      let matchedBatchName: string | null = null;
      if (batchRef) {
        const b =
          batchByCode.get(batchRef.toUpperCase()) || batchByName.get(batchRef.toLowerCase());
        if (!b) {
          errors.push(`Batch "${batchRef}" not found`);
        } else {
          matchedBatchId = b.id;
          matchedBatchName = b.name;
        }
      }

      if (email) seenEmails.add(email);
      seenCodes.add(studentCode);

      return {
        rowNumber,
        valid: errors.length === 0,
        errors,
        normalized: {
          fullName,
          email,
          studentCode,
          phone,
          collegeName,
          course,
          batchRef: batchRef || null,
          matchedBatchId,
          matchedBatchName,
          isActive,
        },
      };
    });

    const validRows = evaluated.filter((r) => r.valid);
    const invalidRows = evaluated.filter((r) => !r.valid);

    if (dryRun) {
      return res.json({
        dryRun: true,
        summary: {
          total: evaluated.length,
          valid: validRows.length,
          invalid: invalidRows.length,
        },
        rows: evaluated,
      });
    }

    if (invalidRows.length > 0 && !skipInvalid) {
      return res.status(400).json({
        error: `${invalidRows.length} row(s) failed validation. Fix invalid rows or choose to import valid rows only.`,
        summary: {
          total: evaluated.length,
          valid: validRows.length,
          invalid: invalidRows.length,
        },
        rows: evaluated,
      });
    }

    if (validRows.length === 0) {
      return res.status(400).json({ error: 'No valid rows available to import' });
    }

    const createdList = await db.transaction(async (tx) => {
      const insertedAll: Array<{ id: number; studentCode: string; email: string }> = [];
      for (const item of validRows) {
        const n = item.normalized;
        const [created] = await tx
          .insert(students)
          .values({
            profileId: profileByEmail.get(n.email) ?? null,
            studentCode: n.studentCode,
            fullName: n.fullName,
            email: n.email,
            phone: n.phone,
            collegeName: n.collegeName,
            course: n.course,
            isActive: n.isActive,
          })
          .returning({ id: students.id, studentCode: students.studentCode, email: students.email });

        if (n.matchedBatchId) {
          await tx
            .insert(batchStudents)
            .values({ batchId: n.matchedBatchId, studentId: created.id })
            .onConflictDoNothing();
        }
        insertedAll.push(created);
      }
      return insertedAll;
    });

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'bulk_import_students',
      entityType: 'student',
      summary: `Bulk imported ${createdList.length} students (${invalidRows.length} skipped)`,
      metadata: { importedCount: createdList.length, skippedCount: invalidRows.length },
    });

    res.status(201).json({
      importedCount: createdList.length,
      skippedCount: invalidRows.length,
      created: createdList,
    });
  } catch (error) {
    console.error('POST /api/students/import failed:', error);
    res.status(500).json({ error: 'Failed to import students' });
  }
});

// Bulk Actions (Activate, Deactivate, Assign Batch)
adminRouter.post('/students/bulk', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const { action, studentIds, batchId } = req.body || {};
    if (!['activate', 'deactivate', 'assign_batch'].includes(action)) {
      return res.status(400).json({ error: 'Invalid bulk action' });
    }
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one student' });
    }
    const cleanIds = Array.from(
      new Set(studentIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))
    );
    if (cleanIds.length === 0) {
      return res.status(400).json({ error: 'No valid student IDs supplied' });
    }

    if (action === 'activate' || action === 'deactivate') {
      const nextActive = action === 'activate';
      const targetStudents = await db
        .select({ id: students.id, profileId: students.profileId })
        .from(students)
        .where(inArray(students.id, cleanIds));

      await db
        .update(students)
        .set({ isActive: nextActive })
        .where(inArray(students.id, cleanIds));

      const pIds = targetStudents
        .map((s) => s.profileId)
        .filter((id): id is number => Boolean(id));
      if (pIds.length > 0) {
        await db
          .update(profiles)
          .set({ isActive: nextActive, updatedAt: new Date() })
          .where(inArray(profiles.id, pIds));
      }

      await logAdminActivity({
        actorProfileId: req.trueProfile!.id,
        actorName: req.trueProfile!.fullName,
        actorRole: req.trueProfile!.role,
        action: `bulk_${action}_students`,
        entityType: 'student',
        summary: `${nextActive ? 'Activated' : 'Deactivated'} ${cleanIds.length} students`,
      });

      return res.json({ updatedCount: cleanIds.length, action });
    }

    // assign_batch
    const parsedBatchId = Number(batchId);
    if (!Number.isInteger(parsedBatchId) || parsedBatchId <= 0) {
      return res.status(400).json({ error: 'Valid batch ID is required for batch assignment' });
    }
    const batchExists = await db
      .select({ id: batches.id, name: batches.name })
      .from(batches)
      .where(eq(batches.id, parsedBatchId))
      .limit(1);
    if (batchExists.length === 0) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    await db
      .insert(batchStudents)
      .values(cleanIds.map((studentId) => ({ batchId: parsedBatchId, studentId })))
      .onConflictDoNothing();

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'bulk_assign_batch',
      entityType: 'batch',
      entityId: parsedBatchId,
      summary: `Assigned ${cleanIds.length} students to batch ${batchExists[0].name}`,
    });

    res.json({ updatedCount: cleanIds.length, action, batchId: parsedBatchId });
  } catch (error) {
    console.error('POST /api/students/bulk failed:', error);
    res.status(500).json({ error: 'Failed to execute bulk student action' });
  }
});

adminRouter.patch('/students/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid student ID' });
    }

    const existing = await db.select().from(students).where(eq(students.id, id)).limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Student not found' });

    const {
      studentCode,
      fullName,
      email,
      phone,
      collegeName,
      course,
      photoUrl,
      isActive,
      batchIds,
    } = req.body || {};

    const patch: Record<string, unknown> = {};
    if (typeof studentCode === 'string' && studentCode.trim()) patch.studentCode = studentCode.trim().toUpperCase();
    if (typeof fullName === 'string' && fullName.trim()) patch.fullName = fullName.trim();
    if (typeof email === 'string' && email.trim()) patch.email = email.trim().toLowerCase();
    if (typeof phone === 'string') patch.phone = phone.trim() || null;
    if (typeof collegeName === 'string') patch.collegeName = collegeName.trim() || null;
    if (typeof course === 'string') patch.course = course.trim() || null;
    if (typeof photoUrl === 'string') patch.photoUrl = photoUrl.trim() || null;
    if (typeof isActive === 'boolean') patch.isActive = isActive;

    const updated =
      Object.keys(patch).length > 0
        ? (await db.update(students).set(patch).where(eq(students.id, id)).returning())[0]
        : existing[0];

    if (typeof isActive === 'boolean' && updated.profileId) {
      await db
        .update(profiles)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(profiles.id, updated.profileId));
    }

    if (Array.isArray(batchIds)) {
      await db.delete(batchStudents).where(eq(batchStudents.studentId, id));
      for (const bId of batchIds) {
        const parsed = Number(bId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchStudents)
            .values({ batchId: parsed, studentId: id })
            .onConflictDoNothing();
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'update_student',
      entityType: 'student',
      entityId: id,
      summary: `Updated student ${updated.fullName} (${updated.studentCode})`,
    });

    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/students/:id failed:', error);
    res.status(500).json({ error: 'Failed to update student' });
  }
});

// Mentors
adminRouter.get('/mentors', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const allMentors = await db.select().from(mentors).orderBy(desc(mentors.createdAt));
    const filtered =
      req.effectiveRole === 'mentor'
        ? allMentors.filter((m) => m.id === req.effectiveMentorId)
        : allMentors;

    const [bmRows, allBatches] = await Promise.all([
      db.select().from(batchMentors),
      db.select().from(batches),
    ]);
    const batchMap = new Map(allBatches.map((b) => [b.id, b]));

    const enriched = filtered.map((m) => ({
      ...m,
      batches: bmRows
        .filter((bm) => bm.mentorId === m.id)
        .map((bm) => batchMap.get(bm.batchId))
        .filter((b): b is NonNullable<typeof b> => Boolean(b)),
    }));

    res.json(enriched);
  } catch (error) {
    console.error('GET /api/mentors failed:', error);
    res.status(500).json({ error: 'Failed to load mentors' });
  }
});

adminRouter.post('/mentors', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const {
      mentorCode,
      fullName,
      email,
      phone,
      department,
      specialization,
      batchIds,
      isActive = true,
    } = req.body || {};

    if (!fullName || !email || typeof fullName !== 'string' || typeof email !== 'string') {
      return res.status(400).json({ error: 'Full name and email are required' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const code =
      typeof mentorCode === 'string' && mentorCode.trim()
        ? mentorCode.trim().toUpperCase()
        : `MNT-${String(Date.now()).slice(-5)}`;

    const existing = await db
      .select()
      .from(mentors)
      .where(eq(mentors.email, normalizedEmail))
      .limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'A mentor with this email already exists' });
    }

    const linkedProfile = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, normalizedEmail))
      .limit(1);

    if (linkedProfile[0] && linkedProfile[0].role !== 'admin') {
      await db
        .update(profiles)
        .set({ role: 'mentor', updatedAt: new Date() })
        .where(eq(profiles.id, linkedProfile[0].id));
    }

    const inserted = await db
      .insert(mentors)
      .values({
        profileId: linkedProfile[0]?.id ?? null,
        mentorCode: code,
        fullName: fullName.trim(),
        email: normalizedEmail,
        phone: typeof phone === 'string' ? phone.trim() || null : null,
        department: typeof department === 'string' ? department.trim() || null : null,
        specialization: typeof specialization === 'string' ? specialization.trim() || null : null,
        isActive: Boolean(isActive),
      })
      .returning();

    const created = inserted[0];

    if (Array.isArray(batchIds)) {
      for (const bId of batchIds) {
        const parsed = Number(bId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchMentors)
            .values({ batchId: parsed, mentorId: created.id })
            .onConflictDoNothing();
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'create_mentor',
      entityType: 'mentor',
      entityId: created.id,
      summary: `Created mentor ${created.fullName} (${created.mentorCode})`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('POST /api/mentors failed:', error);
    res.status(500).json({ error: 'Failed to create mentor' });
  }
});

adminRouter.patch('/mentors/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid mentor ID' });
    }
    const existing = await db.select().from(mentors).where(eq(mentors.id, id)).limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Mentor not found' });

    const { fullName, email, phone, department, specialization, isActive, batchIds } = req.body || {};
    const patch: Record<string, unknown> = {};
    if (typeof fullName === 'string' && fullName.trim()) patch.fullName = fullName.trim();
    if (typeof email === 'string' && email.trim()) patch.email = email.trim().toLowerCase();
    if (typeof phone === 'string') patch.phone = phone.trim() || null;
    if (typeof department === 'string') patch.department = department.trim() || null;
    if (typeof specialization === 'string') patch.specialization = specialization.trim() || null;
    if (typeof isActive === 'boolean') patch.isActive = isActive;

    const updated =
      Object.keys(patch).length > 0
        ? (await db.update(mentors).set(patch).where(eq(mentors.id, id)).returning())[0]
        : existing[0];

    if (typeof isActive === 'boolean' && updated.profileId) {
      await db
        .update(profiles)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(profiles.id, updated.profileId));
    }

    if (Array.isArray(batchIds)) {
      await db.delete(batchMentors).where(eq(batchMentors.mentorId, id));
      for (const bId of batchIds) {
        const parsed = Number(bId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchMentors)
            .values({ batchId: parsed, mentorId: id })
            .onConflictDoNothing();
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'update_mentor',
      entityType: 'mentor',
      entityId: id,
      summary: `Updated mentor ${updated.fullName} (${updated.mentorCode})`,
    });

    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/mentors/:id failed:', error);
    res.status(500).json({ error: 'Failed to update mentor' });
  }
});

// Batches
adminRouter.get('/batches', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const policy = await getPolicySettings();
    let batchRows = await db.select().from(batches).orderBy(desc(batches.createdAt));

    if (req.effectiveRole === 'mentor') {
      if (!req.effectiveMentorId) return res.json([]);
      const allowedBatchIds = await getAuthorizedBatchIdsForMentor(req.effectiveMentorId);
      const set = new Set(allowedBatchIds);
      batchRows = batchRows.filter((b) => set.has(b.id));
    }

    const [bsRows, bmRows, allStudents, allMentors, allSessions, allRecords] = await Promise.all([
      db.select().from(batchStudents),
      db.select().from(batchMentors),
      db.select().from(students),
      db.select().from(mentors),
      selectAllSessionsOrdered(),
      db.select().from(attendanceRecords),
    ]);

    const studentMap = new Map(allStudents.map((s) => [s.id, s]));
    const mentorMap = new Map(allMentors.map((m) => [m.id, m]));

    const enriched = batchRows.map((batch) => {
      const bStudents = bsRows
        .filter((bs) => bs.batchId === batch.id)
        .map((bs) => studentMap.get(bs.studentId))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      const bMentors = bmRows
        .filter((bm) => bm.batchId === batch.id)
        .map((bm) => mentorMap.get(bm.mentorId))
        .filter((m): m is NonNullable<typeof m> => Boolean(m));

      const bSessions = allSessions.filter(
        (s) => s.batchId === batch.id && s.status !== 'cancelled' && s.isEligible
      );
      const bSessionIds = new Set(bSessions.map((s) => s.id));
      const bRecs = allRecords.filter((r) => bSessionIds.has(r.sessionId));

      let attended = 0;
      let denom = 0;
      for (const r of bRecs) {
        if (r.status === 'present' || r.status === 'late') {
          attended += 1;
          denom += 1;
        } else if (r.status === 'absent') {
          denom += 1;
        } else if (r.status === 'excused' && policy.includeExcusedInDenominator) {
          denom += 1;
        } else if (r.status === 'leave' && policy.includeLeaveInDenominator) {
          denom += 1;
        }
      }

      return {
        ...batch,
        students: bStudents,
        mentors: bMentors,
        studentCount: bStudents.length,
        mentorCount: bMentors.length,
        sessionCount: bSessions.length,
        attendancePercentage: denom > 0 ? Math.round((attended / denom) * 1000) / 10 : null,
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('GET /api/batches failed:', error);
    res.status(500).json({ error: 'Failed to load batches' });
  }
});

adminRouter.post('/batches', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const { name, code, description, startDate, endDate, isActive = true, studentIds, mentorIds } =
      req.body || {};

    if (!name || !startDate || typeof name !== 'string' || typeof startDate !== 'string') {
      return res.status(400).json({ error: 'Batch name and start date are required' });
    }

    const batchCode =
      typeof code === 'string' && code.trim()
        ? code.trim().toUpperCase()
        : `BATCH-${String(Date.now()).slice(-4)}`;

    const existing = await db.select().from(batches).where(eq(batches.code, batchCode)).limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Batch code already exists' });
    }

    const inserted = await db
      .insert(batches)
      .values({
        name: name.trim(),
        code: batchCode,
        description: typeof description === 'string' ? description.trim() || null : null,
        startDate,
        endDate: typeof endDate === 'string' && endDate ? endDate : null,
        isActive: Boolean(isActive),
      })
      .returning();

    const created = inserted[0];

    if (Array.isArray(studentIds)) {
      for (const sId of studentIds) {
        const parsed = Number(sId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchStudents)
            .values({ batchId: created.id, studentId: parsed })
            .onConflictDoNothing();
        }
      }
    }

    if (Array.isArray(mentorIds)) {
      for (const mId of mentorIds) {
        const parsed = Number(mId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchMentors)
            .values({ batchId: created.id, mentorId: parsed })
            .onConflictDoNothing();
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'create_batch',
      entityType: 'batch',
      entityId: created.id,
      summary: `Created batch ${created.name} (${created.code})`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('POST /api/batches failed:', error);
    res.status(500).json({ error: 'Failed to create batch' });
  }
});

adminRouter.patch('/batches/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid batch ID' });
    }

    const existing = await db.select().from(batches).where(eq(batches.id, id)).limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Batch not found' });

    const { name, code, description, startDate, endDate, isActive, studentIds, mentorIds } =
      req.body || {};

    const patch: Record<string, unknown> = {};
    if (typeof name === 'string' && name.trim()) patch.name = name.trim();
    if (typeof code === 'string' && code.trim()) patch.code = code.trim().toUpperCase();
    if (typeof description === 'string') patch.description = description.trim() || null;
    if (typeof startDate === 'string' && startDate) patch.startDate = startDate;
    if (typeof endDate === 'string') patch.endDate = endDate || null;
    if (typeof isActive === 'boolean') patch.isActive = isActive;

    const updated =
      Object.keys(patch).length > 0
        ? (await db.update(batches).set(patch).where(eq(batches.id, id)).returning())[0]
        : existing[0];

    if (Array.isArray(studentIds)) {
      await db.delete(batchStudents).where(eq(batchStudents.batchId, id));
      for (const sId of studentIds) {
        const parsed = Number(sId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchStudents)
            .values({ batchId: id, studentId: parsed })
            .onConflictDoNothing();
        }
      }
    }

    if (Array.isArray(mentorIds)) {
      await db.delete(batchMentors).where(eq(batchMentors.batchId, id));
      for (const mId of mentorIds) {
        const parsed = Number(mId);
        if (Number.isInteger(parsed) && parsed > 0) {
          await db
            .insert(batchMentors)
            .values({ batchId: id, mentorId: parsed })
            .onConflictDoNothing();
        }
      }
    }

    await logAdminActivity({
      actorProfileId: req.trueProfile!.id,
      actorName: req.trueProfile!.fullName,
      actorRole: req.trueProfile!.role,
      action: 'update_batch',
      entityType: 'batch',
      entityId: id,
      summary: `Updated batch ${updated.name} (${updated.code})`,
    });

    res.json(updated);
  } catch (error) {
    console.error('PATCH /api/batches/:id failed:', error);
    res.status(500).json({ error: 'Failed to update batch' });
  }
});

// Admin Security & Activity Overview
adminRouter.get('/security/overview', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const [secRows, actRows, auditRows, allStudents, allSessions, allProfiles] = await Promise.all([
      db.select().from(securityEvents).orderBy(desc(securityEvents.createdAt)).limit(150),
      db.select().from(adminActivityLogs).orderBy(desc(adminActivityLogs.createdAt)).limit(150),
      db.select().from(attendanceAuditLogs).orderBy(desc(attendanceAuditLogs.changedAt)).limit(150),
      db.select({ id: students.id, fullName: students.fullName, studentCode: students.studentCode }).from(students),
      db.select({ id: sessions.id, title: sessions.title, sessionDate: sessions.sessionDate }).from(sessions),
      db.select({ id: profiles.id, fullName: profiles.fullName, role: profiles.role }).from(profiles),
    ]);

    const stMap = new Map(allStudents.map((s) => [s.id, s]));
    const sessMap = new Map(allSessions.map((s) => [s.id, s]));
    const profMap = new Map(allProfiles.map((p) => [p.id, p]));

    const last24h = Date.now() - 24 * 60 * 60 * 1000;
    const recentFailures = secRows.filter((e) => new Date(e.createdAt).getTime() >= last24h);
    const byStudent = new Map<number, number>();
    for (const f of recentFailures) {
      if (f.studentId) byStudent.set(f.studentId, (byStudent.get(f.studentId) || 0) + 1);
    }
    const flaggedStudents = Array.from(byStudent.entries())
      .filter(([, count]) => count >= 2)
      .map(([studentId, attempts]) => ({
        studentId,
        studentName: stMap.get(studentId)?.fullName || `Student #${studentId}`,
        studentCode: stMap.get(studentId)?.studentCode || '',
        attempts,
      }))
      .sort((a, b) => b.attempts - a.attempts);

    res.json({
      summary: {
        totalSecurityEvents: secRows.length,
        last24hFailedAttempts: recentFailures.length,
        highSeverityCount: secRows.filter((e) => e.severity === 'high').length,
        adminActionsCount: actRows.length,
        attendanceChangesCount: auditRows.length,
      },
      flaggedStudents,
      securityEvents: secRows.map((e) => ({
        ...e,
        studentName: e.studentId ? stMap.get(e.studentId)?.fullName || null : null,
        studentCode: e.studentId ? stMap.get(e.studentId)?.studentCode || null : null,
        sessionTitle: e.sessionId ? sessMap.get(e.sessionId)?.title || null : null,
      })),
      adminActivityLogs: actRows,
      attendanceAuditLogs: auditRows.map((a) => ({
        ...a,
        studentName: stMap.get(a.studentId)?.fullName || 'Student',
        studentCode: stMap.get(a.studentId)?.studentCode || '',
        sessionTitle: sessMap.get(a.sessionId)?.title || 'Session',
        sessionDate: sessMap.get(a.sessionId)?.sessionDate || '',
        changedByName: profMap.get(a.changedByProfileId)?.fullName || 'Staff',
        changedByRole: profMap.get(a.changedByProfileId)?.role || 'mentor',
      })),
    });
  } catch (error) {
    console.error('GET /api/security/overview failed:', error);
    res.status(500).json({ error: 'Failed to load security & audit overview' });
  }
});

// Admin Dashboard
adminRouter.get('/dashboard/admin', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const policy = await getPolicySettings();
    const today = todayIso();

    const [
      allStudents,
      allMentors,
      allBatches,
      allSessions,
      allParticipants,
      allRecords,
      allLeaves,
      auditRows,
      allProfiles,
      allBatchStudents,
    ] = await Promise.all([
      db.select().from(students),
      db.select().from(mentors),
      db.select().from(batches),
      selectAllSessionsOrdered(),
      db.select().from(sessionParticipants),
      db.select().from(attendanceRecords).orderBy(desc(attendanceRecords.updatedAt)),
      db.select().from(leaveRequests).orderBy(desc(leaveRequests.createdAt)),
      db.select().from(attendanceAuditLogs).orderBy(desc(attendanceAuditLogs.changedAt)).limit(8),
      db.select({ id: profiles.id, fullName: profiles.fullName }).from(profiles),
      db.select().from(batchStudents),
    ]);

    const activeStudents = allStudents.filter((s) => s.isActive).length;
    const inactiveStudents = allStudents.length - activeStudents;

    const sessionMap = new Map(allSessions.map((s) => [s.id, s]));
    const studentMap = new Map(allStudents.map((s) => [s.id, s]));
    const profileMap = new Map(allProfiles.map((p) => [p.id, p.fullName]));
    const batchMap = new Map(allBatches.map((b) => [b.id, b]));

    let overallAttended = 0;
    let overallDenom = 0;
    for (const r of allRecords) {
      const s = sessionMap.get(r.sessionId);
      if (!s || !s.isEligible || s.status === 'cancelled') continue;
      if (r.status === 'present' || r.status === 'late') {
        overallAttended += 1;
        overallDenom += 1;
      } else if (r.status === 'absent') {
        overallDenom += 1;
      } else if (r.status === 'excused' && policy.includeExcusedInDenominator) {
        overallDenom += 1;
      } else if (r.status === 'leave' && policy.includeLeaveInDenominator) {
        overallDenom += 1;
      }
    }

    const todaySessionIds = new Set(
      allSessions
        .filter((s) => s.sessionDate === today && s.status !== 'cancelled' && !isArchivedSession(s))
        .map((s) => s.id)
    );
    const todayRecs = allRecords.filter((r) => todaySessionIds.has(r.sessionId));
    const todaySummary = {
      sessionsToday: todaySessionIds.size,
      present: todayRecs.filter((r) => r.status === 'present').length,
      late: todayRecs.filter((r) => r.status === 'late').length,
      absent: todayRecs.filter((r) => r.status === 'absent').length,
      excused: todayRecs.filter((r) => r.status === 'excused' || r.status === 'leave').length,
      totalMarked: todayRecs.length,
    };

    const dateGroups = new Map<string, { date: string; present: number; late: number; absent: number; excused: number }>();
    for (const s of [...allSessions].reverse()) {
      if (s.status === 'cancelled') continue;
      if (!dateGroups.has(s.sessionDate)) {
        dateGroups.set(s.sessionDate, { date: s.sessionDate, present: 0, late: 0, absent: 0, excused: 0 });
      }
    }
    for (const r of allRecords) {
      const s = sessionMap.get(r.sessionId);
      if (!s || s.status === 'cancelled') continue;
      const g = dateGroups.get(s.sessionDate);
      if (!g) continue;
      if (r.status === 'present') g.present += 1;
      else if (r.status === 'late') g.late += 1;
      else if (r.status === 'absent') g.absent += 1;
      else g.excused += 1;
    }
    const overviewChart = Array.from(dateGroups.values()).slice(-14);

    const studentSummaries = allStudents
      .filter((st) => st.isActive)
      .map((st) => {
        const mySIds = allParticipants.filter((p) => p.studentId === st.id).map((p) => p.sessionId);
        const mySess = mySIds.map((id) => sessionMap.get(id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
        const myRecs = allRecords.filter((r) => r.studentId === st.id);
        const summary = computeAttendanceSummaryFromRows(st.id, mySess, myRecs, policy);
        return { student: st, summary };
      });

    const lowAttendanceStudents = studentSummaries
      .filter((item) => item.summary.attendancePercentage !== null && item.summary.attendancePercentage < policy.lowAttendanceThreshold)
      .sort((a, b) => (a.summary.attendancePercentage ?? 0) - (b.summary.attendancePercentage ?? 0))
      .slice(0, 10);

    const batchComparison = allBatches.map((b) => {
      const bSessions = allSessions.filter((s) => s.batchId === b.id && s.status !== 'cancelled' && s.isEligible);
      const bSIds = new Set(bSessions.map((s) => s.id));
      const bRecs = allRecords.filter((r) => bSIds.has(r.sessionId));
      const present = bRecs.filter((r) => r.status === 'present').length;
      const late = bRecs.filter((r) => r.status === 'late').length;
      const absent = bRecs.filter((r) => r.status === 'absent').length;
      let denom = present + late + absent;
      if (policy.includeExcusedInDenominator) denom += bRecs.filter((r) => r.status === 'excused').length;
      if (policy.includeLeaveInDenominator) denom += bRecs.filter((r) => r.status === 'leave').length;
      return {
        batchId: b.id,
        name: b.name,
        code: b.code,
        sessionCount: bSessions.length,
        attendancePercentage: denom > 0 ? Math.round(((present + late) / denom) * 1000) / 10 : 0,
      };
    });

    const sessionWiseMini = allSessions
      .filter((s) => s.status !== 'cancelled')
      .map((s) => {
        const assigned = allParticipants.filter((p) => p.sessionId === s.id).length;
        const recs = allRecords.filter((r) => r.sessionId === s.id);
        const present = recs.filter((r) => r.status === 'present' || r.status === 'late').length;
        const absent = recs.filter((r) => r.status === 'absent').length;
        return {
          sessionId: s.id,
          title: s.title,
          sessionDate: s.sessionDate,
          assigned,
          absent,
          attendancePercentage: assigned > 0 ? Math.round((present / assigned) * 1000) / 10 : null,
        };
      });

    const smartInsights = generateSmartInsights({
      studentWise: studentSummaries.map((item) => ({
        ...item.summary,
        studentCode: item.student.studentCode,
        fullName: item.student.fullName,
        batches: allBatchStudents
          .filter((bs) => bs.studentId === item.student.id)
          .map((bs) => batchMap.get(bs.batchId)?.name)
          .filter(Boolean)
          .join(', '),
      })),
      batchWise: batchComparison.map((b) => ({
        ...b,
        attendancePercentage: b.sessionCount > 0 ? b.attendancePercentage : null,
      })),
      sessionWise: sessionWiseMini,
      records: allRecords,
      sessions: allSessions,
      policy,
    });

    const recentActivity = allRecords.slice(0, 10).map((r) => ({
      id: r.id,
      status: r.status,
      markMethod: r.markMethod,
      lateMinutes: r.lateMinutes,
      updatedAt: r.updatedAt,
      studentName: studentMap.get(r.studentId)?.fullName || 'Unknown Student',
      studentCode: studentMap.get(r.studentId)?.studentCode || '',
      sessionTitle: sessionMap.get(r.sessionId)?.title || 'Session',
      sessionDate: sessionMap.get(r.sessionId)?.sessionDate || '',
    }));

    const recentSessions = allSessions
      .filter((s) => !isArchivedSession(s))
      .slice(0, 8)
      .map((s) => {
      const assignedCount = allParticipants.filter((p) => p.sessionId === s.id).length;
      const sRecs = allRecords.filter((r) => r.sessionId === s.id);
      const present = sRecs.filter((r) => r.status === 'present' || r.status === 'late').length;
      const absent = sRecs.filter((r) => r.status === 'absent').length;
      return {
        ...s,
        assignedCount,
        presentCount: present,
        absentCount: absent,
        attendancePercentage: assignedCount > 0 ? Math.round((present / assignedCount) * 1000) / 10 : null,
      };
    });

    const recentLeaves = allLeaves.slice(0, 6).map((l) => ({
      ...l,
      documentData: undefined,
      studentName: studentMap.get(l.studentId)?.fullName || 'Student',
      studentCode: studentMap.get(l.studentId)?.studentCode || '',
    }));

    const recentAuditLogs = auditRows.map((a) => ({
      ...a,
      studentName: studentMap.get(a.studentId)?.fullName || 'Student',
      sessionTitle: sessionMap.get(a.sessionId)?.title || 'Session',
      changedByName: profileMap.get(a.changedByProfileId) || 'Staff',
    }));

    res.json({
      stats: {
        totalStudents: allStudents.length,
        totalMentors: allMentors.length,
        activeStudents,
        inactiveStudents,
        totalBatches: allBatches.length,
        totalSessions: allSessions.filter((s) => !isArchivedSession(s)).length,
        belowThresholdCount: studentSummaries.filter(
          (i) => i.summary.attendancePercentage !== null && i.summary.attendancePercentage < policy.lowAttendanceThreshold
        ).length,
        overallAttendancePercentage:
          overallDenom > 0 ? Math.round((overallAttended / overallDenom) * 1000) / 10 : null,
        todaySummary,
      },
      overviewChart,
      batchComparison,
      smartInsights,
      recentAuditLogs,
      recentActivity,
      recentSessions,
      lowAttendanceStudents,
      recentLeaves,
      policy,
    });
  } catch (error) {
    console.error('GET /api/dashboard/admin failed:', error);
    res.status(500).json({ error: 'Failed to load admin dashboard' });
  }
});

// Mentor Dashboard
adminRouter.get('/dashboard/mentor', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const policy = await getPolicySettings();
    const today = todayIso();
    const mentorId = req.effectiveMentorId;
    const profileId = req.trueProfile!.id;

    const authorizedStudentIds =
      req.effectiveRole === 'admin'
        ? (await db.select({ id: students.id }).from(students)).map((s) => s.id)
        : mentorId
        ? await getAuthorizedStudentIdsForMentor(mentorId)
        : [];

    const authorizedSessionIds =
      req.effectiveRole === 'admin'
        ? (await db.select({ id: sessions.id }).from(sessions)).map((s) => s.id)
        : await getAuthorizedSessionIdsForMentor(mentorId, profileId);

    const [allStudents, mentorSessions, allParticipants, allRecords, allLeaves] = await Promise.all([
      authorizedStudentIds.length > 0
        ? db.select().from(students).where(inArray(students.id, authorizedStudentIds))
        : Promise.resolve([]),
      authorizedSessionIds.length > 0
        ? selectSessionsByIds(authorizedSessionIds)
        : Promise.resolve([]),
      authorizedSessionIds.length > 0
        ? db.select().from(sessionParticipants).where(inArray(sessionParticipants.sessionId, authorizedSessionIds))
        : Promise.resolve([]),
      authorizedSessionIds.length > 0
        ? db.select().from(attendanceRecords).where(inArray(attendanceRecords.sessionId, authorizedSessionIds))
        : Promise.resolve([]),
      authorizedStudentIds.length > 0
        ? db.select().from(leaveRequests).where(inArray(leaveRequests.studentId, authorizedStudentIds))
        : Promise.resolve([]),
    ]);

    const todaySessions = mentorSessions.filter(
      (s) => s.sessionDate === today && s.status !== 'cancelled' && !isArchivedSession(s)
    );
    const upcomingSessions = mentorSessions.filter((s) => s.status === 'upcoming');
    const completedSessions = mentorSessions.filter((s) => s.status === 'completed');

    const todayIds = new Set(todaySessions.map((s) => s.id));
    const todayRecs = allRecords.filter((r) => todayIds.has(r.sessionId));
    const presentToday = todayRecs.filter((r) => r.status === 'present' || r.status === 'late').length;
    const absentToday = todayRecs.filter((r) => r.status === 'absent').length;
    const lateArrivalsCount = allRecords.filter((r) => r.status === 'late' || r.lateMinutes > 0).length;
    const pendingLeaveCount = allLeaves.filter((l) => l.status === 'pending').length;

    const sessionMap = new Map(mentorSessions.map((s) => [s.id, s]));

    const studentSummaries = allStudents
      .filter((st) => st.isActive)
      .map((st) => {
        const stSessionIds = allParticipants.filter((p) => p.studentId === st.id).map((p) => p.sessionId);
        const stSessions = stSessionIds.map((id) => sessionMap.get(id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
        const stRecs = allRecords.filter((r) => r.studentId === st.id);
        const summary = computeAttendanceSummaryFromRows(st.id, stSessions, stRecs, policy);
        return { student: st, summary };
      });

    const lowAttendanceStudents = studentSummaries
      .filter((item) => item.summary.attendancePercentage !== null && item.summary.attendancePercentage < policy.lowAttendanceThreshold)
      .sort((a, b) => (a.summary.attendancePercentage ?? 0) - (b.summary.attendancePercentage ?? 0));

    // Daily trend for chart (last 10 active session dates)
    const dateGroups = new Map<string, { date: string; present: number; late: number; absent: number }>();
    for (const s of [...mentorSessions].reverse()) {
      if (s.status === 'cancelled') continue;
      if (!dateGroups.has(s.sessionDate)) {
        dateGroups.set(s.sessionDate, { date: s.sessionDate, present: 0, late: 0, absent: 0 });
      }
    }
    for (const r of allRecords) {
      const s = sessionMap.get(r.sessionId);
      if (!s || s.status === 'cancelled') continue;
      const g = dateGroups.get(s.sessionDate);
      if (!g) continue;
      if (r.status === 'present') g.present += 1;
      else if (r.status === 'late') g.late += 1;
      else if (r.status === 'absent') g.absent += 1;
    }
    const dailyTrend = Array.from(dateGroups.values()).slice(-10);

    const recentSessions = mentorSessions
      .filter((s) => !isArchivedSession(s))
      .slice(0, 10)
      .map((s) => {
      const assigned = allParticipants.filter((p) => p.sessionId === s.id).length;
      const recs = allRecords.filter((r) => r.sessionId === s.id);
      const present = recs.filter((r) => r.status === 'present' || r.status === 'late').length;
      const absent = recs.filter((r) => r.status === 'absent').length;
      return {
        ...s,
        assignedStudents: assigned,
        presentStudents: present,
        absentStudents: absent,
        attendancePercentage: assigned > 0 ? Math.round((present / assigned) * 1000) / 10 : null,
      };
    });

    const smartInsights = generateSmartInsights({
      studentWise: studentSummaries.map((item) => ({
        ...item.summary,
        studentCode: item.student.studentCode,
        fullName: item.student.fullName,
      })),
      batchWise: [],
      sessionWise: recentSessions.map((s) => ({
        sessionId: s.id,
        title: s.title,
        sessionDate: s.sessionDate,
        assigned: s.assignedStudents,
        absent: s.absentStudents,
        attendancePercentage: s.attendancePercentage,
      })),
      records: allRecords,
      sessions: mentorSessions,
      policy,
    });

    res.json({
      stats: {
        totalAssignedStudents: allStudents.length,
        totalSessions: mentorSessions.filter((s) => !isArchivedSession(s)).length,
        sessionsToday: todaySessions.length,
        upcomingSessions: upcomingSessions.length,
        completedSessions: completedSessions.length,
        presentToday,
        absentToday,
        lateArrivalsCount,
        pendingLeaveCount,
        studentsBelowThreshold: lowAttendanceStudents.length,
      },
      dailyTrend,
      smartInsights,
      recentSessions,
      lowAttendanceStudents,
      policy,
    });
  } catch (error) {
    console.error('GET /api/dashboard/mentor failed:', error);
    res.status(500).json({ error: 'Failed to load mentor dashboard' });
  }
});

// Student Dashboard
adminRouter.get('/dashboard/student', requireAuth, async (req: AuthRequest, res) => {
  try {
    const policy = await getPolicySettings();
    const studentId = req.effectiveStudentId;
    if (!studentId) {
      return res.json({
        student: null,
        summary: {
          studentId: 0,
          totalAssignedEligible: 0,
          eligibleDenominator: 0,
          presentCount: 0,
          lateCount: 0,
          absentCount: 0,
          excusedCount: 0,
          leaveCount: 0,
          attendedCount: 0,
          attendancePercentage: null,
          tier: 'unrated',
        },
        upcomingSessions: [],
        recentSessions: [],
        leaveHistory: [],
        monthlyTrend: [],
        heatmap: [],
        policy,
      });
    }

    const [stRows, partRows, recRows, leaveRows] = await Promise.all([
      db.select().from(students).where(eq(students.id, studentId)).limit(1),
      db.select().from(sessionParticipants).where(eq(sessionParticipants.studentId, studentId)),
      db.select().from(attendanceRecords).where(eq(attendanceRecords.studentId, studentId)),
      db.select().from(leaveRequests).where(eq(leaveRequests.studentId, studentId)).orderBy(desc(leaveRequests.createdAt)),
    ]);

    const sIds = partRows.map((p) => p.sessionId);
    const assignedSessions = await selectSessionsByIds(sIds);

    const summary = computeAttendanceSummaryFromRows(studentId, assignedSessions, recRows, policy);
    const recMap = new Map(recRows.map((r) => [r.sessionId, r]));

    // Monthly Trend
    const monthMap = new Map<string, { month: string; present: number; late: number; absent: number; percentage: number }>();
    for (const s of assignedSessions) {
      if (s.status === 'cancelled' || !s.isEligible) continue;
      const rec = recMap.get(s.id);
      const status = rec?.status || (s.status === 'completed' ? 'absent' : null);
      if (!status) continue;
      const mKey = s.sessionDate.slice(0, 7);
      const cur = monthMap.get(mKey) || { month: mKey, present: 0, late: 0, absent: 0, percentage: 0 };
      if (status === 'present') cur.present += 1;
      else if (status === 'late') cur.late += 1;
      else if (status === 'absent') cur.absent += 1;
      const denom = cur.present + cur.late + cur.absent;
      cur.percentage = denom > 0 ? Math.round(((cur.present + cur.late) / denom) * 1000) / 10 : 0;
      monthMap.set(mKey, cur);
    }
    const monthlyTrend = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

    // Personal Attendance Heatmap (recent dates with activity)
    const heatMap = new Map<string, { date: string; present: number; late: number; absent: number; leave: number }>();
    for (const s of assignedSessions) {
      if (s.status === 'cancelled') continue;
      const rec = recMap.get(s.id);
      const cur = heatMap.get(s.sessionDate) || { date: s.sessionDate, present: 0, late: 0, absent: 0, leave: 0 };
      if (rec?.status === 'present') cur.present += 1;
      else if (rec?.status === 'late') cur.late += 1;
      else if (rec?.status === 'absent' || (!rec && s.status === 'completed')) cur.absent += 1;
      else if (rec?.status === 'leave' || rec?.status === 'excused') cur.leave += 1;
      heatMap.set(s.sessionDate, cur);
    }
    const heatmap = Array.from(heatMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-35);

    const upcomingSessions = assignedSessions
      .filter((s) => s.status === 'upcoming')
      .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate))
      .map((s) => ({ ...s, attendance: recMap.get(s.id) || null }));

    const recentSessions = assignedSessions.slice(0, 12).map((s) => ({
      ...s,
      attendance: recMap.get(s.id) || null,
    }));

    res.json({
      student: stRows[0] || null,
      summary,
      upcomingSessionsCount: upcomingSessions.length,
      upcomingSessions: upcomingSessions.slice(0, 6),
      recentSessions,
      leaveHistory: leaveRows.slice(0, 5).map((l) => ({ ...l, documentData: undefined })),
      monthlyTrend,
      heatmap,
      policy,
    });
  } catch (error) {
    console.error('GET /api/dashboard/student failed:', error);
    res.status(500).json({ error: 'Failed to load student dashboard' });
  }
});

import { Router } from 'express';
import { eq, desc, inArray, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  leaveRequests,
  students,
  sessions,
  sessionParticipants,
  attendanceRecords,
  attendanceAuditLogs,
  notifications,
  batches,
  batchStudents,
  batchMentors,
  mentors,
  profiles,
} from '../db/schema.ts';
import {
  AuthRequest,
  requireAuth,
  requireRole,
  getAuthorizedStudentIdsForMentor,
  getAuthorizedSessionIdsForMentor,
} from './auth.ts';
import {
  getPolicySettings,
  computeAttendanceSummaryFromRows,
  createNotificationIfNotDuplicate,
  generateSmartInsights,
} from './attendance-utils.ts';
import { logAdminActivity } from './audit-security.ts';
import {
  isArchivedSession,
  selectAllSessionsOrdered,
  selectSessionsByIds,
  selectUpcomingSessions,
} from './session-archive-utils.ts';

export const leaveReportsRouter = Router();

function resolveDatePreset(
  preset: unknown,
  dateFrom: unknown,
  dateTo: unknown
): { from: string; to: string } {
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const p = typeof preset === 'string' ? preset : '';

  if (p === 'today') {
    const t = iso(now);
    return { from: t, to: t };
  }
  if (p === 'last_7') {
    const start = new Date(now);
    start.setUTCDate(start.getUTCDate() - 6);
    return { from: iso(start), to: iso(now) };
  }
  if (p === 'last_30') {
    const start = new Date(now);
    start.setUTCDate(start.getUTCDate() - 29);
    return { from: iso(start), to: iso(now) };
  }
  if (p === 'this_month') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return { from: iso(start), to: iso(now) };
  }
  if (p === 'prev_month') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { from: iso(start), to: iso(end) };
  }

  return {
    from: typeof dateFrom === 'string' ? dateFrom : '',
    to: typeof dateTo === 'string' ? dateTo : '',
  };
}

// Leave Requests List
leaveReportsRouter.get('/leave-requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    let rows = await db.select().from(leaveRequests).orderBy(desc(leaveRequests.createdAt));

    if (req.effectiveRole === 'student') {
      if (!req.effectiveStudentId) return res.json([]);
      rows = rows.filter((r) => r.studentId === req.effectiveStudentId);
    } else if (req.effectiveRole === 'mentor') {
      if (!req.effectiveMentorId) return res.json([]);
      const allowedStudents = new Set(await getAuthorizedStudentIdsForMentor(req.effectiveMentorId));
      rows = rows.filter((r) => allowedStudents.has(r.studentId));
    }

    const [allStudents, allProfiles] = await Promise.all([
      db.select().from(students),
      db.select({ id: profiles.id, fullName: profiles.fullName }).from(profiles),
    ]);
    const stMap = new Map(allStudents.map((s) => [s.id, s]));
    const profMap = new Map(allProfiles.map((p) => [p.id, p.fullName]));

    const enriched = rows.map((r) => ({
      ...r,
      hasDocument: Boolean(r.documentData),
      documentData: undefined,
      studentName: stMap.get(r.studentId)?.fullName || 'Student',
      studentCode: stMap.get(r.studentId)?.studentCode || '',
      studentEmail: stMap.get(r.studentId)?.email || '',
      reviewedByName: r.reviewedByProfileId ? profMap.get(r.reviewedByProfileId) || 'Reviewer' : null,
    }));

    res.json(enriched);
  } catch (error) {
    console.error('GET /api/leave-requests failed:', error);
    res.status(500).json({ error: 'Failed to load leave requests' });
  }
});

// Download/View Leave Document securely
leaveReportsRouter.get('/leave-requests/:id/document', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid ID' });

    const rows = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Leave request not found' });
    const lr = rows[0];

    if (req.effectiveRole === 'student' && lr.studentId !== req.effectiveStudentId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (req.effectiveRole === 'mentor') {
      const allowed = req.effectiveMentorId
        ? await getAuthorizedStudentIdsForMentor(req.effectiveMentorId)
        : [];
      if (!allowed.includes(lr.studentId)) return res.status(403).json({ error: 'Forbidden' });
    }

    if (!lr.documentData) return res.status(404).json({ error: 'No supporting document attached' });

    res.json({
      documentName: lr.documentName,
      documentMime: lr.documentMime,
      documentData: lr.documentData,
    });
  } catch (error) {
    console.error('GET /api/leave-requests/:id/document failed:', error);
    res.status(500).json({ error: 'Failed to fetch document' });
  }
});

// Submit Leave Request (Student)
leaveReportsRouter.post('/leave-requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.effectiveRole !== 'student' || !req.effectiveStudentId) {
      return res.status(403).json({ error: 'Only students can submit leave requests' });
    }

    const { startDate, endDate, reason, documentName, documentMime, documentData } = req.body || {};
    if (
      !startDate ||
      !endDate ||
      !reason ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      typeof reason !== 'string' ||
      reason.trim().length < 3
    ) {
      return res.status(400).json({ error: 'Valid start date, end date, and reason are required' });
    }

    if (endDate < startDate) {
      return res.status(400).json({ error: 'End date cannot be earlier than start date' });
    }

    let safeDocData: string | null = null;
    let safeDocName: string | null = null;
    let safeDocMime: string | null = null;

    if (documentData && typeof documentData === 'string') {
      const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
      if (!documentMime || !allowedMimes.includes(documentMime)) {
        return res.status(400).json({ error: 'Supporting document must be PDF, PNG, JPG, or WEBP' });
      }
      if (!documentData.startsWith(`data:${documentMime};base64,`)) {
        return res.status(400).json({ error: 'Invalid supporting document encoding' });
      }
      if (documentData.length > 1_500_000) {
        return res.status(400).json({ error: 'Supporting document must be under 1 MB' });
      }
      safeDocData = documentData;
      safeDocName = typeof documentName === 'string' ? documentName.slice(0, 120) : 'document';
      safeDocMime = documentMime;
    }

    const inserted = await db
      .insert(leaveRequests)
      .values({
        studentId: req.effectiveStudentId,
        startDate,
        endDate,
        reason: reason.trim(),
        documentName: safeDocName,
        documentMime: safeDocMime,
        documentData: safeDocData,
        status: 'pending',
      })
      .returning();

    const created = inserted[0];

    const stRows = await db.select().from(students).where(eq(students.id, req.effectiveStudentId)).limit(1);
    const studentName = stRows[0]?.fullName || 'A student';

    const bsRows = await db
      .select({ batchId: batchStudents.batchId })
      .from(batchStudents)
      .where(eq(batchStudents.studentId, req.effectiveStudentId));
    const bIds = bsRows.map((b) => b.batchId);
    const recipientIds = new Set<number>();

    if (bIds.length > 0) {
      const bmRows = await db
        .select({ mentorId: batchMentors.mentorId })
        .from(batchMentors)
        .where(inArray(batchMentors.batchId, bIds));
      const mIds = bmRows.map((m) => m.mentorId);
      if (mIds.length > 0) {
        const mRows = await db
          .select({ profileId: mentors.profileId })
          .from(mentors)
          .where(inArray(mentors.id, mIds));
        for (const m of mRows) {
          if (m.profileId) recipientIds.add(m.profileId);
        }
      }
    }

    const adminProfiles = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.role, 'admin'));
    for (const a of adminProfiles) recipientIds.add(a.id);

    for (const recipientId of recipientIds) {
      await createNotificationIfNotDuplicate({
        recipientProfileId: recipientId,
        type: 'leave_requested',
        category: 'leave',
        title: 'New Leave Request',
        message: `${studentName} requested leave from ${startDate} to ${endDate}.`,
        relatedEntityType: 'leave_request',
        relatedEntityId: created.id,
      });
    }

    res.status(201).json({ ...created, documentData: undefined, hasDocument: Boolean(safeDocData) });
  } catch (error) {
    console.error('POST /api/leave-requests failed:', error);
    res.status(500).json({ error: 'Failed to submit leave request' });
  }
});

// Cancel Pending Leave Request (Student)
leaveReportsRouter.patch('/leave-requests/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid ID' });

    const rows = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Leave request not found' });
    const lr = rows[0];

    if (req.effectiveRole !== 'student' || lr.studentId !== req.effectiveStudentId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (lr.status !== 'pending') {
      return res.status(400).json({ error: 'Only pending leave requests can be cancelled' });
    }

    const updated = await db
      .update(leaveRequests)
      .set({ status: 'cancelled' })
      .where(eq(leaveRequests.id, id))
      .returning();

    res.json({ ...updated[0], documentData: undefined });
  } catch (error) {
    console.error('PATCH /api/leave-requests/:id/cancel failed:', error);
    res.status(500).json({ error: 'Failed to cancel leave request' });
  }
});

// Approve or Reject Leave Request (Mentor / Admin)
leaveReportsRouter.patch(
  '/leave-requests/:id/review',
  requireAuth,
  requireRole('admin', 'mentor'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid ID' });

      const { decision, reviewerRemarks } = req.body || {};
      if (!['approved', 'rejected'].includes(decision)) {
        return res.status(400).json({ error: 'Decision must be approved or rejected' });
      }

      const rows = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
      if (rows.length === 0) return res.status(404).json({ error: 'Leave request not found' });
      const lr = rows[0];

      if (lr.status !== 'pending') {
        return res.status(400).json({ error: 'This leave request has already been processed' });
      }

      if (req.effectiveRole === 'mentor') {
        const allowed = req.effectiveMentorId
          ? await getAuthorizedStudentIdsForMentor(req.effectiveMentorId)
          : [];
        if (!allowed.includes(lr.studentId)) {
          return res.status(403).json({ error: 'Forbidden: Student is not in your assigned batches' });
        }
      }

      const now = new Date();
      const updated = (
        await db
          .update(leaveRequests)
          .set({
            status: decision,
            reviewedByProfileId: req.trueProfile!.id,
            reviewerRemarks: typeof reviewerRemarks === 'string' ? reviewerRemarks.trim() || null : null,
            reviewedAt: now,
          })
          .where(eq(leaveRequests.id, id))
          .returning()
      )[0];

      if (decision === 'approved') {
        const parts = await db
          .select({ sessionId: sessionParticipants.sessionId })
          .from(sessionParticipants)
          .where(eq(sessionParticipants.studentId, lr.studentId));
        const sIds = parts.map((p) => p.sessionId);

        if (sIds.length > 0) {
          const studentSessions = await selectSessionsByIds(sIds);

          const matchingSessions = studentSessions.filter(
            (s) =>
              s.status !== 'cancelled' &&
              !isArchivedSession(s) &&
              s.sessionDate >= lr.startDate &&
              s.sessionDate <= lr.endDate
          );

          for (const s of matchingSessions) {
            const existingRec = await db
              .select()
              .from(attendanceRecords)
              .where(
                and(
                  eq(attendanceRecords.sessionId, s.id),
                  eq(attendanceRecords.studentId, lr.studentId)
                )
              )
              .limit(1);

            if (existingRec.length === 0) {
              const insertedRec = (
                await db
                  .insert(attendanceRecords)
                  .values({
                    sessionId: s.id,
                    studentId: lr.studentId,
                    status: 'leave',
                    remarks: `Approved leave (${lr.startDate} to ${lr.endDate})`,
                    markedByProfileId: req.trueProfile!.id,
                    markMethod: 'leave_sync',
                  })
                  .returning()
              )[0];

              await db.insert(attendanceAuditLogs).values({
                attendanceRecordId: insertedRec.id,
                sessionId: s.id,
                studentId: lr.studentId,
                previousStatus: null,
                newStatus: 'leave',
                changedByProfileId: req.trueProfile!.id,
                reason: `Leave request #${lr.id} approved`,
                source: 'leave_sync',
              });
            } else if (existingRec[0].status === 'absent') {
              const prevStatus = existingRec[0].status;
              const updatedRec = (
                await db
                  .update(attendanceRecords)
                  .set({
                    status: 'leave',
                    remarks: `Approved leave (${lr.startDate} to ${lr.endDate})`,
                    markedByProfileId: req.trueProfile!.id,
                    markMethod: 'leave_sync',
                    updatedAt: now,
                  })
                  .where(eq(attendanceRecords.id, existingRec[0].id))
                  .returning()
              )[0];

              await db.insert(attendanceAuditLogs).values({
                attendanceRecordId: updatedRec.id,
                sessionId: s.id,
                studentId: lr.studentId,
                previousStatus: prevStatus,
                newStatus: 'leave',
                changedByProfileId: req.trueProfile!.id,
                reason: `Leave request #${lr.id} approved`,
                source: 'leave_sync',
              });
            }
          }
        }
      }

      const stRow = await db.select().from(students).where(eq(students.id, lr.studentId)).limit(1);
      if (stRow[0]?.profileId) {
        await createNotificationIfNotDuplicate({
          recipientProfileId: stRow[0].profileId,
          type: decision === 'approved' ? 'leave_approved' : 'leave_rejected',
          category: 'leave',
          title: decision === 'approved' ? 'Leave Approved' : 'Leave Rejected',
          message: `Your leave request (${lr.startDate} to ${lr.endDate}) was ${decision}.${reviewerRemarks ? ` Note: ${reviewerRemarks}` : ''}`,
          relatedEntityType: 'leave_request',
          relatedEntityId: lr.id,
        });
      }

      await logAdminActivity({
        actorProfileId: req.trueProfile!.id,
        actorName: req.trueProfile!.fullName,
        actorRole: req.trueProfile!.role,
        action: `leave_${decision}`,
        entityType: 'leave_request',
        entityId: id,
        summary: `${decision === 'approved' ? 'Approved' : 'Rejected'} leave request #${id} for ${stRow[0]?.fullName || 'student'} (${lr.startDate} to ${lr.endDate})`,
      });

      res.json({ ...updated, documentData: undefined });
    } catch (error) {
      console.error('PATCH /api/leave-requests/:id/review failed:', error);
      res.status(500).json({ error: 'Failed to process leave review' });
    }
  }
);

// Attendance Calendar Feed
leaveReportsRouter.get('/attendance/calendar', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { studentId, batchId, sessionId } = req.query;
    let targetSessions = await selectAllSessionsOrdered();
    let targetParts = await db.select().from(sessionParticipants);
    let targetRecords = await db.select().from(attendanceRecords);

    if (req.effectiveRole === 'student') {
      if (!req.effectiveStudentId) return res.json([]);
      const mySid = req.effectiveStudentId;
      targetParts = targetParts.filter((p) => p.studentId === mySid);
      const mySessionSet = new Set(targetParts.map((p) => p.sessionId));
      targetSessions = targetSessions.filter((s) => mySessionSet.has(s.id));
      targetRecords = targetRecords.filter((r) => r.studentId === mySid);
    } else if (req.effectiveRole === 'mentor') {
      const allowedSIds = new Set(
        await getAuthorizedSessionIdsForMentor(req.effectiveMentorId, req.trueProfile!.id)
      );
      const allowedStIds = new Set(
        req.effectiveMentorId ? await getAuthorizedStudentIdsForMentor(req.effectiveMentorId) : []
      );
      targetSessions = targetSessions.filter((s) => allowedSIds.has(s.id));
      targetParts = targetParts.filter(
        (p) => allowedSIds.has(p.sessionId) && (allowedStIds.size === 0 || allowedStIds.has(p.studentId))
      );
      targetRecords = targetRecords.filter((r) => allowedSIds.has(r.sessionId));
    }

    if (batchId && Number(batchId) > 0) {
      const bId = Number(batchId);
      targetSessions = targetSessions.filter((s) => s.batchId === bId);
    }
    if (sessionId && Number(sessionId) > 0) {
      const sId = Number(sessionId);
      targetSessions = targetSessions.filter((s) => s.id === sId);
    }

    const filteredSessionSet = new Set(targetSessions.map((s) => s.id));
    targetParts = targetParts.filter((p) => filteredSessionSet.has(p.sessionId));
    targetRecords = targetRecords.filter((r) => filteredSessionSet.has(r.sessionId));

    if (studentId && Number(studentId) > 0 && req.effectiveRole !== 'student') {
      const stId = Number(studentId);
      targetParts = targetParts.filter((p) => p.studentId === stId);
      const stSessionSet = new Set(targetParts.map((p) => p.sessionId));
      targetSessions = targetSessions.filter((s) => stSessionSet.has(s.id));
      targetRecords = targetRecords.filter((r) => r.studentId === stId);
    }

    const allStudents = await db.select().from(students);
    const stMap = new Map(allStudents.map((s) => [s.id, s]));

    const events = targetSessions.map((s) => {
      const recs = targetRecords.filter((r) => r.sessionId === s.id);
      const parts = targetParts.filter((p) => p.sessionId === s.id);

      let displayStatus: 'present' | 'absent' | 'late' | 'excused' | 'cancelled' | 'archived' | 'unmarked' = 'unmarked';
      if (s.status === 'cancelled') {
        displayStatus = 'cancelled';
      } else if (isArchivedSession(s)) {
        displayStatus = 'archived';
      } else if (req.effectiveRole === 'student' || (studentId && Number(studentId) > 0)) {
        const rec = recs[0];
        if (rec) {
          displayStatus =
            rec.status === 'leave' || rec.status === 'excused'
              ? 'excused'
              : (rec.status as 'present' | 'absent' | 'late');
        } else if (s.status === 'completed') {
          displayStatus = 'absent';
        }
      } else {
        const present = recs.filter((r) => r.status === 'present').length;
        const late = recs.filter((r) => r.status === 'late').length;
        const absent = recs.filter((r) => r.status === 'absent').length;
        const excused = recs.filter((r) => r.status === 'excused' || r.status === 'leave').length;
        if (recs.length === 0) displayStatus = 'unmarked';
        else if (absent > present + late) displayStatus = 'absent';
        else if (late > 0 && present === 0) displayStatus = 'late';
        else if (excused > 0 && present + late === 0) displayStatus = 'excused';
        else displayStatus = 'present';
      }

      return {
        id: s.id,
        title: s.title,
        sessionType: s.sessionType,
        sessionDate: s.sessionDate,
        startTime: s.startTime,
        endTime: s.endTime,
        mode: s.mode,
        sessionStatus: s.status,
        displayStatus,
        assignedCount: parts.length,
        presentCount: recs.filter((r) => r.status === 'present').length,
        lateCount: recs.filter((r) => r.status === 'late').length,
        absentCount: recs.filter((r) => r.status === 'absent').length,
        excusedCount: recs.filter((r) => r.status === 'excused' || r.status === 'leave').length,
        studentBreakdown: recs.map((r) => ({
          studentId: r.studentId,
          studentName: stMap.get(r.studentId)?.fullName || 'Student',
          studentCode: stMap.get(r.studentId)?.studentCode || '',
          status: r.status,
          lateMinutes: r.lateMinutes,
        })),
      };
    });

    res.json(events);
  } catch (error) {
    console.error('GET /api/attendance/calendar failed:', error);
    res.status(500).json({ error: 'Failed to load attendance calendar' });
  }
});

// Analytics & Reports (Real DB Records, Scoped by Role + Date Presets + Smart Insights)
leaveReportsRouter.get('/reports/analytics', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const policy = await getPolicySettings();
    const { preset, dateFrom, dateTo, studentId, batchId, sessionId, status } = req.query;
    const range = resolveDatePreset(preset, dateFrom, dateTo);

    let allSessions = await selectAllSessionsOrdered();
    let allStudents = await db.select().from(students);
    let allBatches = await db.select().from(batches);
    let allParts = await db.select().from(sessionParticipants);
    let allRecords = await db.select().from(attendanceRecords);
    let allLeaves = await db.select().from(leaveRequests);
    const allBatchStudents = await db.select().from(batchStudents);

    if (req.effectiveRole === 'mentor') {
      const allowedSIds = new Set(
        await getAuthorizedSessionIdsForMentor(req.effectiveMentorId, req.trueProfile!.id)
      );
      const allowedStIds = new Set(
        req.effectiveMentorId ? await getAuthorizedStudentIdsForMentor(req.effectiveMentorId) : []
      );
      const allowedBIds = new Set(
        req.effectiveMentorId
          ? (
              await db
                .select({ batchId: batchMentors.batchId })
                .from(batchMentors)
                .where(eq(batchMentors.mentorId, req.effectiveMentorId))
            ).map((b) => b.batchId)
          : []
      );

      allSessions = allSessions.filter((s) => allowedSIds.has(s.id));
      allStudents = allStudents.filter((s) => allowedStIds.has(s.id));
      allBatches = allBatches.filter((b) => allowedBIds.has(b.id));
      allParts = allParts.filter((p) => allowedSIds.has(p.sessionId));
      allRecords = allRecords.filter((r) => allowedSIds.has(r.sessionId));
      allLeaves = allLeaves.filter((l) => allowedStIds.has(l.studentId));
    }

    // Keep both cancelled and archived sessions visible in historical session reports,
    // while excluding cancelled sessions from attendance rate / trend denominators.
    let reportSessions = allSessions;
    if (range.from) {
      reportSessions = reportSessions.filter((s) => s.sessionDate >= range.from);
    }
    if (range.to) {
      reportSessions = reportSessions.filter((s) => s.sessionDate <= range.to);
    }
    if (batchId && Number(batchId) > 0) {
      const bId = Number(batchId);
      reportSessions = reportSessions.filter((s) => s.batchId === bId);
    }
    if (sessionId && Number(sessionId) > 0) {
      const sId = Number(sessionId);
      reportSessions = reportSessions.filter((s) => s.id === sId);
    }

    const filteredSessions = reportSessions.filter((s) => s.status !== 'cancelled');
    const reportSessionIds = new Set(reportSessions.map((s) => s.id));
    const filteredSessionIds = new Set(filteredSessions.map((s) => s.id));
    let filteredStudents = allStudents;
    if (batchId && Number(batchId) > 0) {
      const bId = Number(batchId);
      const bStSet = new Set(allBatchStudents.filter((bs) => bs.batchId === bId).map((bs) => bs.studentId));
      filteredStudents = filteredStudents.filter((s) => bStSet.has(s.id));
    }
    if (studentId && Number(studentId) > 0) {
      const stId = Number(studentId);
      filteredStudents = filteredStudents.filter((s) => s.id === stId);
    }

    const filteredStudentIds = new Set(filteredStudents.map((s) => s.id));

    let filteredRecords = allRecords.filter(
      (r) => filteredSessionIds.has(r.sessionId) && filteredStudentIds.has(r.studentId)
    );
    let reportRecords = allRecords.filter(
      (r) => reportSessionIds.has(r.sessionId) && filteredStudentIds.has(r.studentId)
    );
    if (typeof status === 'string' && status && status !== 'all') {
      filteredRecords = filteredRecords.filter((r) => r.status === status);
      reportRecords = reportRecords.filter((r) => r.status === status);
    }

    const sessionMap = new Map(filteredSessions.map((s) => [s.id, s]));
    const studentMap = new Map(allStudents.map((s) => [s.id, s]));
    const batchMap = new Map(allBatches.map((b) => [b.id, b]));

    const dailyMap = new Map<
      string,
      { date: string; present: number; late: number; absent: number; excused: number; leave: number; sessions: number }
    >();
    for (const s of filteredSessions) {
      const cur = dailyMap.get(s.sessionDate) || {
        date: s.sessionDate,
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        leave: 0,
        sessions: 0,
      };
      cur.sessions += 1;
      dailyMap.set(s.sessionDate, cur);
    }
    for (const r of filteredRecords) {
      const s = sessionMap.get(r.sessionId);
      if (!s) continue;
      const d = dailyMap.get(s.sessionDate);
      if (!d) continue;
      if (r.status === 'present') d.present += 1;
      else if (r.status === 'late') d.late += 1;
      else if (r.status === 'absent') d.absent += 1;
      else if (r.status === 'excused') d.excused += 1;
      else if (r.status === 'leave') d.leave += 1;
    }
    const dailyTrend = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    const heatmap = dailyTrend.map((d) => {
      const attended = d.present + d.late;
      const denom = attended + d.absent;
      return {
        date: d.date,
        sessions: d.sessions,
        attended,
        absent: d.absent,
        total: denom,
        percentage: denom > 0 ? Math.round((attended / denom) * 1000) / 10 : null,
      };
    });

    const weeklyMap = new Map<string, { week: string; present: number; late: number; absent: number; total: number }>();
    for (const d of dailyTrend) {
      const dt = new Date(`${d.date}T00:00:00Z`);
      const day = dt.getUTCDay();
      const diff = (day === 0 ? -6 : 1) - day;
      dt.setUTCDate(dt.getUTCDate() + diff);
      const weekKey = dt.toISOString().slice(0, 10);
      const cur = weeklyMap.get(weekKey) || { week: weekKey, present: 0, late: 0, absent: 0, total: 0 };
      cur.present += d.present;
      cur.late += d.late;
      cur.absent += d.absent;
      cur.total += d.present + d.late + d.absent;
      weeklyMap.set(weekKey, cur);
    }
    const weeklyTrend = Array.from(weeklyMap.values()).sort((a, b) => a.week.localeCompare(b.week));

    const monthlyMap = new Map<string, { month: string; present: number; late: number; absent: number; percentage: number }>();
    for (const d of dailyTrend) {
      const mKey = d.date.slice(0, 7);
      const cur = monthlyMap.get(mKey) || { month: mKey, present: 0, late: 0, absent: 0, percentage: 0 };
      cur.present += d.present;
      cur.late += d.late;
      cur.absent += d.absent;
      const denom = cur.present + cur.late + cur.absent;
      cur.percentage = denom > 0 ? Math.round(((cur.present + cur.late) / denom) * 1000) / 10 : 0;
      monthlyMap.set(mKey, cur);
    }
    const monthlyTrend = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));

    const studentWise = filteredStudents.map((st) => {
      const stPartSessionIds = allParts
        .filter((p) => p.studentId === st.id && filteredSessionIds.has(p.sessionId))
        .map((p) => p.sessionId);
      const stSessions = stPartSessionIds
        .map((id) => sessionMap.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      const stRecords = filteredRecords.filter((r) => r.studentId === st.id);
      const summary = computeAttendanceSummaryFromRows(st.id, stSessions, stRecords, policy);
      const stBatches = allBatchStudents
        .filter((bs) => bs.studentId === st.id)
        .map((bs) => batchMap.get(bs.batchId)?.name)
        .filter(Boolean);

      return {
        ...summary,
        studentCode: st.studentCode,
        fullName: st.fullName,
        email: st.email,
        batches: stBatches.join(', ') || 'Unassigned',
      };
    });

    const ratedStudents = studentWise.filter((s) => s.attendancePercentage !== null);
    const topStudents = [...ratedStudents]
      .sort((a, b) => (b.attendancePercentage ?? 0) - (a.attendancePercentage ?? 0))
      .slice(0, 10);
    const lowestStudents = [...ratedStudents]
      .sort((a, b) => (a.attendancePercentage ?? 0) - (b.attendancePercentage ?? 0))
      .slice(0, 10);

    const sessionWise = [...reportSessions]
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))
      .map((s) => {
        const assigned = allParts.filter(
          (p) => p.sessionId === s.id && filteredStudentIds.has(p.studentId)
        ).length;
        const recs = reportRecords.filter((r) => r.sessionId === s.id);
        const present = recs.filter((r) => r.status === 'present').length;
        const late = recs.filter((r) => r.status === 'late').length;
        const absent = recs.filter((r) => r.status === 'absent').length;
        const excused = recs.filter((r) => r.status === 'excused').length;
        const leave = recs.filter((r) => r.status === 'leave').length;
        return {
          sessionId: s.id,
          title: s.title,
          sessionType: s.sessionType,
          sessionDate: s.sessionDate,
          startTime: s.startTime,
          batchName: s.batchId ? batchMap.get(s.batchId)?.name || '—' : 'All / Custom',
          status: s.status,
          archivedAt: s.archivedAt,
          assigned,
          present,
          late,
          absent,
          excused,
          leave,
          attendancePercentage:
            s.status !== 'cancelled' && assigned > 0
              ? Math.round(((present + late) / assigned) * 1000) / 10
              : null,
        };
      });

    const batchWise = allBatches.map((b) => {
      const bSessions = filteredSessions.filter((s) => s.batchId === b.id && s.isEligible);
      const bSIds = new Set(bSessions.map((s) => s.id));
      const bRecs = filteredRecords.filter((r) => bSIds.has(r.sessionId));
      const present = bRecs.filter((r) => r.status === 'present').length;
      const late = bRecs.filter((r) => r.status === 'late').length;
      const absent = bRecs.filter((r) => r.status === 'absent').length;
      const excused = bRecs.filter((r) => r.status === 'excused').length;
      const leave = bRecs.filter((r) => r.status === 'leave').length;
      let denom = present + late + absent;
      if (policy.includeExcusedInDenominator) denom += excused;
      if (policy.includeLeaveInDenominator) denom += leave;
      return {
        batchId: b.id,
        name: b.name,
        code: b.code,
        sessionCount: bSessions.length,
        present,
        late,
        absent,
        excused,
        leave,
        attendancePercentage: denom > 0 ? Math.round(((present + late) / denom) * 1000) / 10 : null,
      };
    });

    const lateArrivals = filteredRecords
      .filter((r) => r.status === 'late' || r.lateMinutes > 0)
      .map((r) => {
        const s = sessionMap.get(r.sessionId);
        const st = studentMap.get(r.studentId);
        return {
          id: r.id,
          studentId: r.studentId,
          studentCode: st?.studentCode || '',
          studentName: st?.fullName || 'Student',
          sessionId: r.sessionId,
          sessionTitle: s?.title || 'Session',
          sessionDate: s?.sessionDate || '',
          scheduledStart: s?.startTime || '—',
          checkInTime: r.checkInTime,
          lateMinutes: r.lateMinutes,
          status: r.status,
          markMethod: r.markMethod,
        };
      })
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));

    // Late arrival analysis per student
    const lateGroup = new Map<number, { studentId: number; fullName: string; studentCode: string; lateCount: number; totalMinutes: number }>();
    for (const l of lateArrivals) {
      const cur = lateGroup.get(l.studentId) || {
        studentId: l.studentId,
        fullName: l.studentName,
        studentCode: l.studentCode,
        lateCount: 0,
        totalMinutes: 0,
      };
      cur.lateCount += 1;
      cur.totalMinutes += l.lateMinutes || 0;
      lateGroup.set(l.studentId, cur);
    }
    const lateAnalysis = Array.from(lateGroup.values())
      .map((g) => ({
        ...g,
        avgLateMinutes: Math.round(g.totalMinutes / g.lateCount),
      }))
      .sort((a, b) => b.lateCount - a.lateCount);

    const leaveReport = allLeaves
      .filter((l) => filteredStudentIds.has(l.studentId))
      .filter((l) => (!range.from || l.endDate >= range.from) && (!range.to || l.startDate <= range.to))
      .map((l) => ({
        id: l.id,
        studentCode: studentMap.get(l.studentId)?.studentCode || '',
        studentName: studentMap.get(l.studentId)?.fullName || 'Student',
        startDate: l.startDate,
        endDate: l.endDate,
        reason: l.reason,
        status: l.status,
        createdAt: l.createdAt,
      }));

    const lowAttendance = studentWise
      .filter(
        (sw) =>
          sw.attendancePercentage !== null &&
          sw.attendancePercentage < policy.lowAttendanceThreshold
      )
      .sort((a, b) => (a.attendancePercentage ?? 0) - (b.attendancePercentage ?? 0));

    const totals = {
      present: filteredRecords.filter((r) => r.status === 'present').length,
      late: filteredRecords.filter((r) => r.status === 'late').length,
      absent: filteredRecords.filter((r) => r.status === 'absent').length,
      excused: filteredRecords.filter((r) => r.status === 'excused').length,
      leave: filteredRecords.filter((r) => r.status === 'leave').length,
    };

    const smartInsights = generateSmartInsights({
      studentWise,
      batchWise,
      sessionWise,
      records: filteredRecords,
      sessions: filteredSessions,
      policy,
    });

    res.json({
      appliedRange: range,
      policy,
      totals,
      dailyTrend,
      weeklyTrend,
      monthlyTrend,
      heatmap,
      studentWise,
      topStudents,
      lowestStudents,
      sessionWise,
      batchWise,
      lateArrivals,
      lateAnalysis,
      leaveReport,
      lowAttendance,
      smartInsights,
    });
  } catch (error) {
    console.error('GET /api/reports/analytics failed:', error);
    res.status(500).json({ error: 'Failed to generate analytics report' });
  }
});

// Send Upcoming Session Reminders (Admin/Mentor)
leaveReportsRouter.post('/notifications/send-reminders', requireAuth, requireRole('admin', 'mentor'), async (req: AuthRequest, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrowDt = new Date();
    tomorrowDt.setUTCDate(tomorrowDt.getUTCDate() + 1);
    const tomorrow = tomorrowDt.toISOString().slice(0, 10);

    let upcoming = await selectUpcomingSessions();
    upcoming = upcoming.filter((s) => s.sessionDate >= today && s.sessionDate <= tomorrow);

    if (req.effectiveRole === 'mentor') {
      const allowedIds = new Set(
        await getAuthorizedSessionIdsForMentor(req.effectiveMentorId, req.trueProfile!.id)
      );
      upcoming = upcoming.filter((s) => allowedIds.has(s.id));
    }

    let remindersSent = 0;
    for (const s of upcoming) {
      const parts = await db
        .select({ studentId: sessionParticipants.studentId })
        .from(sessionParticipants)
        .where(eq(sessionParticipants.sessionId, s.id));
      const sIds = parts.map((p) => p.studentId);
      if (sIds.length === 0) continue;

      const stRows = await db
        .select({ id: students.id, profileId: students.profileId })
        .from(students)
        .where(inArray(students.id, sIds));
      for (const st of stRows) {
        if (!st.profileId) continue;
        await createNotificationIfNotDuplicate({
          recipientProfileId: st.profileId,
          type: 'upcoming_session_reminder',
          category: 'session',
          title: 'Upcoming Session Reminder',
          message: `Reminder: "${s.title}" is scheduled on ${s.sessionDate}${s.startTime ? ` at ${s.startTime}` : ''} (${s.mode}).`,
          relatedEntityType: 'session',
          relatedEntityId: s.id,
          alertKey: `reminder:session_${s.id}:student_${st.id}`,
        });
        remindersSent += 1;
      }
    }

    res.json({ sessionsScanned: upcoming.length, remindersSent });
  } catch (error) {
    console.error('POST /api/notifications/send-reminders failed:', error);
    res.status(500).json({ error: 'Failed to send session reminders' });
  }
});

// Notifications (also surfaces same-day upcoming session reminders automatically for students)
leaveReportsRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.effectiveRole === 'student' && req.effectiveStudentId && req.trueProfile) {
      const today = new Date().toISOString().slice(0, 10);
      const parts = await db
        .select({ sessionId: sessionParticipants.sessionId })
        .from(sessionParticipants)
        .where(eq(sessionParticipants.studentId, req.effectiveStudentId));
      const sIds = parts.map((p) => p.sessionId);
      if (sIds.length > 0) {
        const todayUpcoming = (await selectSessionsByIds(sIds)).filter(
          (s) => s.status === 'upcoming' && s.sessionDate === today
        );

        for (const s of todayUpcoming) {
          await createNotificationIfNotDuplicate({
            recipientProfileId: req.trueProfile.id,
            type: 'upcoming_session_reminder',
            category: 'session',
            title: 'Session Scheduled Today',
            message: `"${s.title}" is scheduled today${s.startTime ? ` at ${s.startTime}` : ''} (${s.mode}).`,
            relatedEntityType: 'session',
            relatedEntityId: s.id,
            alertKey: `reminder:session_${s.id}:student_${req.effectiveStudentId}`,
          });
        }
      }
    }

    const list = await db
      .select()
      .from(notifications)
      .where(eq(notifications.recipientProfileId, req.trueProfile!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(100);
    res.json(list);
  } catch (error) {
    console.error('GET /api/notifications failed:', error);
    res.status(500).json({ error: 'Failed to load notifications' });
  }
});

leaveReportsRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid ID' });

    const updated = await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.recipientProfileId, req.trueProfile!.id)
        )
      )
      .returning();

    if (updated.length === 0) return res.status(404).json({ error: 'Notification not found' });
    res.json(updated[0]);
  } catch (error) {
    console.error('PATCH /api/notifications/:id/read failed:', error);
    res.status(500).json({ error: 'Failed to update notification' });
  }
});

leaveReportsRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.recipientProfileId, req.trueProfile!.id));
    res.json({ ok: true });
  } catch (error) {
    console.error('POST /api/notifications/read-all failed:', error);
    res.status(500).json({ error: 'Failed to mark notifications as read' });
  }
});

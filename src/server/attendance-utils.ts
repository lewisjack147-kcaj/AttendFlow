import { eq, inArray, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  systemSettings,
  sessionParticipants,
  attendanceRecords,
  students,
  profiles,
  notifications,
  batchStudents,
  batchMentors,
  mentors,
} from '../db/schema.ts';
import { selectSessionsByIds } from './session-archive-utils.ts';

export interface AttendancePolicy {
  lowAttendanceThreshold: number;
  warningThreshold: number;
  goodThreshold: number;
  lateGraceMinutes: number;
  includeExcusedInDenominator: boolean;
  includeLeaveInDenominator: boolean;
  qrExpirySeconds: number;
}

export async function getPolicySettings(): Promise<AttendancePolicy> {
  try {
    const existing = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'default'))
      .limit(1);

    if (existing.length > 0) {
      return existing[0];
    }

    const inserted = await db
      .insert(systemSettings)
      .values({ key: 'default' })
      .onConflictDoNothing()
      .returning();

    if (inserted.length > 0) return inserted[0];

    const retry = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'default'))
      .limit(1);
    if (retry.length > 0) return retry[0];
  } catch (error) {
    console.error('Failed to read system settings:', error);
  }

  return {
    lowAttendanceThreshold: 75,
    warningThreshold: 80,
    goodThreshold: 90,
    lateGraceMinutes: 10,
    includeExcusedInDenominator: false,
    includeLeaveInDenominator: false,
    qrExpirySeconds: 45,
  };
}

export interface StudentAttendanceSummary {
  studentId: number;
  totalAssignedEligible: number;
  eligibleDenominator: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  leaveCount: number;
  attendedCount: number;
  attendancePercentage: number | null;
  tier: 'good' | 'normal' | 'warning' | 'critical' | 'unrated';
}

export function computeAttendanceSummaryFromRows(
  studentId: number,
  assignedSessions: Array<{
    id: number;
    status: string;
    isEligible: boolean;
  }>,
  records: Array<{
    sessionId: number;
    studentId: number;
    status: string;
  }>,
  policy: AttendancePolicy
): StudentAttendanceSummary {
  const eligibleSessions = assignedSessions.filter(
    (s) => s.isEligible && s.status !== 'cancelled'
  );
  const recordBySession = new Map<number, string>();
  for (const r of records) {
    if (r.studentId === studentId) {
      recordBySession.set(r.sessionId, r.status);
    }
  }

  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let excusedCount = 0;
  let leaveCount = 0;
  let eligibleDenominator = 0;

  for (const s of eligibleSessions) {
    const recStatus = recordBySession.get(s.id);
    if (!recStatus) {
      if (s.status === 'completed') {
        absentCount += 1;
        eligibleDenominator += 1;
      }
      continue;
    }

    if (recStatus === 'present') {
      presentCount += 1;
      eligibleDenominator += 1;
    } else if (recStatus === 'late') {
      lateCount += 1;
      eligibleDenominator += 1;
    } else if (recStatus === 'absent') {
      absentCount += 1;
      eligibleDenominator += 1;
    } else if (recStatus === 'excused') {
      excusedCount += 1;
      if (policy.includeExcusedInDenominator) eligibleDenominator += 1;
    } else if (recStatus === 'leave') {
      leaveCount += 1;
      if (policy.includeLeaveInDenominator) eligibleDenominator += 1;
    }
  }

  const attendedCount = presentCount + lateCount;
  const attendancePercentage =
    eligibleDenominator > 0
      ? Math.round((attendedCount / eligibleDenominator) * 1000) / 10
      : null;

  let tier: StudentAttendanceSummary['tier'] = 'unrated';
  if (attendancePercentage !== null) {
    if (attendancePercentage >= policy.goodThreshold) tier = 'good';
    else if (attendancePercentage >= policy.warningThreshold) tier = 'normal';
    else if (attendancePercentage >= policy.lowAttendanceThreshold) tier = 'warning';
    else tier = 'critical';
  }

  return {
    studentId,
    totalAssignedEligible: eligibleSessions.length,
    eligibleDenominator,
    presentCount,
    lateCount,
    absentCount,
    excusedCount,
    leaveCount,
    attendedCount,
    attendancePercentage,
    tier,
  };
}

export function computeLateMinutes(
  sessionDate: string,
  startTime: string | null,
  checkInDate: Date,
  tzOffsetMinutes?: number
): number {
  if (!startTime || !/^\d{2}:\d{2}/.test(startTime)) return 0;

  const [year, month, day] = sessionDate.split('-').map(Number);
  const [hour, minute] = startTime.slice(0, 5).split(':').map(Number);
  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) return 0;

  let checkInLocalMs = checkInDate.getTime();
  let scheduledMs: number;

  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    checkInLocalMs = checkInDate.getTime() - tzOffsetMinutes * 60_000;
    scheduledMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  } else {
    scheduledMs = new Date(year, month - 1, day, hour, minute, 0).getTime();
  }

  const diffMinutes = Math.floor((checkInLocalMs - scheduledMs) / 60_000);
  return diffMinutes > 0 ? diffMinutes : 0;
}

export type NotificationCategory = 'session' | 'attendance' | 'leave' | 'alert' | 'general';

function inferCategory(type: string): NotificationCategory {
  if (type.includes('session')) return 'session';
  if (type.includes('leave')) return 'leave';
  if (type.includes('low_attendance') || type.includes('warning') || type.includes('alert')) {
    return 'alert';
  }
  if (type.includes('attendance') || type.includes('absent') || type.includes('late')) {
    return 'attendance';
  }
  return 'general';
}

export async function createNotificationIfNotDuplicate(params: {
  recipientProfileId: number;
  type: string;
  category?: NotificationCategory;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: number;
  alertKey?: string;
}) {
  if (params.alertKey) {
    const existing = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.recipientProfileId, params.recipientProfileId),
          eq(notifications.alertKey, params.alertKey),
          eq(notifications.isRead, false)
        )
      )
      .limit(1);
    if (existing.length > 0) return;
  }

  await db.insert(notifications).values({
    recipientProfileId: params.recipientProfileId,
    type: params.type,
    category: params.category || inferCategory(params.type),
    title: params.title,
    message: params.message,
    relatedEntityType: params.relatedEntityType || null,
    relatedEntityId: params.relatedEntityId || null,
    alertKey: params.alertKey || null,
  });
}

export interface SmartInsight {
  id: string;
  type: 'warning' | 'critical' | 'positive' | 'info';
  title: string;
  description: string;
  isEstimate?: boolean;
}

export function generateSmartInsights(params: {
  studentWise: Array<
    StudentAttendanceSummary & {
      studentCode: string;
      fullName: string;
      batches?: string;
    }
  >;
  batchWise: Array<{
    batchId: number;
    name: string;
    code: string;
    sessionCount: number;
    attendancePercentage: number | null;
  }>;
  sessionWise: Array<{
    sessionId: number;
    title: string;
    sessionDate: string;
    assigned: number;
    absent: number;
    attendancePercentage: number | null;
  }>;
  records: Array<{
    sessionId: number;
    studentId: number;
    status: string;
    lateMinutes: number;
  }>;
  sessions: Array<{
    id: number;
    sessionDate: string;
    status: string;
    isEligible: boolean;
  }>;
  policy: AttendancePolicy;
}): SmartInsight[] {
  const insights: SmartInsight[] = [];
  const { studentWise, batchWise, sessionWise, records, sessions: sessionList, policy } = params;

  // 1. Students below threshold
  const belowThreshold = studentWise.filter(
    (s) => s.attendancePercentage !== null && s.attendancePercentage < policy.lowAttendanceThreshold
  );
  if (belowThreshold.length > 0) {
    const names = belowThreshold
      .slice(0, 3)
      .map((s) => `${s.fullName} (${s.attendancePercentage}%)`)
      .join(', ');
    insights.push({
      id: 'below-threshold',
      type: 'critical',
      title: `${belowThreshold.length} student${belowThreshold.length > 1 ? 's' : ''} below ${policy.lowAttendanceThreshold}% threshold`,
      description: `Immediate mentor follow-up recommended: ${names}${belowThreshold.length > 3 ? ` +${belowThreshold.length - 3} more` : ''}.`,
    });
  }

  // 2. Frequent latecomers (>= 2 late records)
  const lateByStudent = new Map<number, { count: number; totalMins: number }>();
  for (const r of records) {
    if (r.status === 'late' || r.lateMinutes > 0) {
      const cur = lateByStudent.get(r.studentId) || { count: 0, totalMins: 0 };
      cur.count += 1;
      cur.totalMins += r.lateMinutes || 0;
      lateByStudent.set(r.studentId, cur);
    }
  }
  const frequentLate = studentWise
    .map((s) => ({
      student: s,
      lateStats: lateByStudent.get(s.studentId),
    }))
    .filter((item) => item.lateStats && item.lateStats.count >= 2)
    .sort((a, b) => (b.lateStats?.count ?? 0) - (a.lateStats?.count ?? 0));

  if (frequentLate.length > 0) {
    const top = frequentLate[0];
    insights.push({
      id: 'frequent-latecomers',
      type: 'warning',
      title: `${frequentLate.length} frequent latecomer${frequentLate.length > 1 ? 's' : ''} detected`,
      description: `Most frequent: ${top.student.fullName} (${top.lateStats!.count} late check-ins, ${top.lateStats!.totalMins} total mins late).`,
    });
  }

  // 3. Decreasing vs Improving student trends (compare earlier half vs recent half of recorded eligible sessions)
  const sessionDateMap = new Map(sessionList.map((s) => [s.id, s.sessionDate]));
  let decliningStudents: Array<{ name: string; delta: number }> = [];
  let improvingCount = 0;

  for (const sw of studentWise) {
    const stRecs = records
      .filter((r) => r.studentId === sw.studentId && (r.status === 'present' || r.status === 'late' || r.status === 'absent'))
      .map((r) => ({ ...r, date: sessionDateMap.get(r.sessionId) || '' }))
      .sort((a, b) => a.date.localeCompare(b.date));

    if (stRecs.length >= 4) {
      const mid = Math.floor(stRecs.length / 2);
      const firstHalf = stRecs.slice(0, mid);
      const secondHalf = stRecs.slice(mid);
      const firstPct =
        (firstHalf.filter((r) => r.status === 'present' || r.status === 'late').length / firstHalf.length) * 100;
      const secondPct =
        (secondHalf.filter((r) => r.status === 'present' || r.status === 'late').length / secondHalf.length) * 100;
      const delta = Math.round(secondPct - firstPct);
      if (delta <= -15) {
        decliningStudents.push({ name: sw.fullName, delta });
      } else if (delta >= 15) {
        improvingCount += 1;
      }
    }
  }

  if (decliningStudents.length > 0) {
    decliningStudents.sort((a, b) => a.delta - b.delta);
    insights.push({
      id: 'decreasing-trend',
      type: 'warning',
      title: `Decreasing attendance trend for ${decliningStudents.length} student${decliningStudents.length > 1 ? 's' : ''}`,
      description: `${decliningStudents[0].name} dropped ${Math.abs(decliningStudents[0].delta)}% between earlier and recent sessions (trend estimate).`,
      isEstimate: true,
    });
  }

  if (improvingCount > 0) {
    insights.push({
      id: 'improving-trend',
      type: 'positive',
      title: `${improvingCount} student${improvingCount > 1 ? 's' : ''} showing improved attendance`,
      description: `Recent check-in consistency rose by 15%+ compared to earlier sessions (trend estimate).`,
      isEstimate: true,
    });
  }

  // 4. Low-attendance batches
  const lowBatches = batchWise.filter(
    (b) => b.attendancePercentage !== null && b.attendancePercentage < policy.warningThreshold
  );
  if (lowBatches.length > 0) {
    const worst = [...lowBatches].sort(
      (a, b) => (a.attendancePercentage ?? 0) - (b.attendancePercentage ?? 0)
    )[0];
    insights.push({
      id: 'low-batch',
      type: 'warning',
      title: `Batch attention needed: ${worst.name}`,
      description: `Average batch attendance is ${worst.attendancePercentage}% across ${worst.sessionCount} eligible sessions.`,
    });
  }

  // 5. High-absence sessions
  const highAbsenceSessions = sessionWise
    .filter((s) => s.assigned > 0 && s.absent > 0 && s.absent / s.assigned >= 0.3)
    .sort((a, b) => b.absent - a.absent);
  if (highAbsenceSessions.length > 0) {
    const s = highAbsenceSessions[0];
    insights.push({
      id: 'high-absence-session',
      type: 'info',
      title: `High absence rate in "${s.title}"`,
      description: `${s.absent} of ${s.assigned} assigned interns were marked absent on ${s.sessionDate}.`,
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: 'healthy-baseline',
      type: 'positive',
      title: 'Attendance metrics are within healthy policy bounds',
      description: `No critical drops or high-absence anomalies detected in the selected window.`,
    });
  }

  return insights;
}

export async function evaluateLowAttendanceAlertsForStudents(studentIds: number[]) {
  if (studentIds.length === 0) return;
  const policy = await getPolicySettings();

  const targetStudents = await db
    .select()
    .from(students)
    .where(inArray(students.id, studentIds));
  const participantRows = await db
    .select()
    .from(sessionParticipants)
    .where(inArray(sessionParticipants.studentId, studentIds));
  const allSessionIds = Array.from(new Set(participantRows.map((p) => p.sessionId)));
  if (allSessionIds.length === 0) return;

  const sessionRows = await selectSessionsByIds(allSessionIds);
  const sessionMap = new Map(sessionRows.map((s) => [s.id, s]));

  const recordRows = await db
    .select()
    .from(attendanceRecords)
    .where(inArray(attendanceRecords.studentId, studentIds));

  const adminProfiles = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.role, 'admin'));

  for (const st of targetStudents) {
    const stSessionIds = participantRows
      .filter((p) => p.studentId === st.id)
      .map((p) => p.sessionId);
    const stSessions = stSessionIds
      .map((id) => sessionMap.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    const stRecords = recordRows.filter((r) => r.studentId === st.id);

    const summary = computeAttendanceSummaryFromRows(st.id, stSessions, stRecords, policy);
    if (
      summary.attendancePercentage !== null &&
      summary.eligibleDenominator >= 1 &&
      summary.attendancePercentage < policy.lowAttendanceThreshold
    ) {
      const alertKey = `low_attendance:student_${st.id}:threshold_${policy.lowAttendanceThreshold}`;
      const msg = `${st.fullName} (${st.studentCode}) is at ${summary.attendancePercentage}% attendance, below the ${policy.lowAttendanceThreshold}% policy threshold.`;

      if (st.profileId) {
        await createNotificationIfNotDuplicate({
          recipientProfileId: st.profileId,
          type: 'low_attendance_warning',
          category: 'alert',
          title: 'Low Attendance Warning',
          message: `Your current attendance is ${summary.attendancePercentage}%, which is below the ${policy.lowAttendanceThreshold}% requirement.`,
          relatedEntityType: 'student',
          relatedEntityId: st.id,
          alertKey,
        });
      }

      const stBatches = await db
        .select({ batchId: batchStudents.batchId })
        .from(batchStudents)
        .where(eq(batchStudents.studentId, st.id));
      const bIds = stBatches.map((b) => b.batchId);
      const mentorProfileIds = new Set<number>();

      if (bIds.length > 0) {
        const bmRows = await db
          .select({ mentorId: batchMentors.mentorId })
          .from(batchMentors)
          .where(inArray(batchMentors.batchId, bIds));
        const mIds = bmRows.map((m) => m.mentorId);
        if (mIds.length > 0) {
          const mentorRows = await db
            .select({ profileId: mentors.profileId })
            .from(mentors)
            .where(inArray(mentors.id, mIds));
          for (const mr of mentorRows) {
            if (mr.profileId) mentorProfileIds.add(mr.profileId);
          }
        }
      }

      for (const a of adminProfiles) {
        mentorProfileIds.add(a.id);
      }

      for (const recipientId of mentorProfileIds) {
        await createNotificationIfNotDuplicate({
          recipientProfileId: recipientId,
          type: 'low_attendance_warning',
          category: 'alert',
          title: 'Low Attendance Alert',
          message: msg,
          relatedEntityType: 'student',
          relatedEntityId: st.id,
          alertKey,
        });
      }
    }
  }
}

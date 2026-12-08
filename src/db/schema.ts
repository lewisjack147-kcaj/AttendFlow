import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    avatarUrl: text('avatar_url'),
    role: text('role').notNull().default('student'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('profiles_role_idx').on(table.role)]
);

export const batches = pgTable('batches', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  description: text('description'),
  startDate: text('start_date').notNull(),
  endDate: text('end_date'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mentors = pgTable('mentors', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  mentorCode: text('mentor_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone'),
  department: text('department'),
  specialization: text('specialization'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const batchMentors = pgTable(
  'batch_mentors',
  {
    id: serial('id').primaryKey(),
    batchId: integer('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    mentorId: integer('mentor_id')
      .notNull()
      .references(() => mentors.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('batch_mentors_unique_idx').on(table.batchId, table.mentorId)]
);

export const students = pgTable('students', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  studentCode: text('student_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone'),
  collegeName: text('college_name'),
  course: text('course'),
  photoUrl: text('photo_url'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const batchStudents = pgTable(
  'batch_students',
  {
    id: serial('id').primaryKey(),
    batchId: integer('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('batch_students_unique_idx').on(table.batchId, table.studentId)]
);

export const sessions = pgTable(
  'sessions',
  {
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
    batchId: integer('batch_id').references(() => batches.id, { onDelete: 'set null' }),
    mentorId: integer('mentor_id').references(() => mentors.id, { onDelete: 'set null' }),
    createdByProfileId: integer('created_by_profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'restrict' }),
    isEligible: boolean('is_eligible').notNull().default(true),
    requireLocation: boolean('require_location').notNull().default(false),
    locationLat: doublePrecision('location_lat'),
    locationLng: doublePrecision('location_lng'),
    allowedRadiusMeters: integer('allowed_radius_meters').notNull().default(150),
    archivedAt: timestamp('archived_at'),
    archivedByProfileId: integer('archived_by_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('sessions_date_idx').on(table.sessionDate),
    index('sessions_status_idx').on(table.status),
    index('sessions_batch_idx').on(table.batchId),
    index('sessions_mentor_idx').on(table.mentorId),
    index('sessions_archived_at_idx').on(table.archivedAt),
  ]
);

export const sessionParticipants = pgTable(
  'session_participants',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('session_participants_unique_idx').on(table.sessionId, table.studentId)]
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'restrict' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'restrict' }),
    status: text('status').notNull(),
    checkInTime: timestamp('check_in_time'),
    lateMinutes: integer('late_minutes').notNull().default(0),
    remarks: text('remarks'),
    markedByProfileId: integer('marked_by_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    markMethod: text('mark_method').notNull().default('manual'),
    checkInLat: doublePrecision('check_in_lat'),
    checkInLng: doublePrecision('check_in_lng'),
    distanceMeters: integer('distance_meters'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('attendance_records_unique_idx').on(table.sessionId, table.studentId),
    index('attendance_student_idx').on(table.studentId),
    index('attendance_status_idx').on(table.status),
  ]
);

export const qrTokens = pgTable(
  'qr_tokens',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull().unique(),
    createdByProfileId: integer('created_by_profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'restrict' }),
    expiresAt: timestamp('expires_at').notNull(),
    isRevoked: boolean('is_revoked').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('qr_tokens_session_idx').on(table.sessionId)]
);

export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'restrict' }),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    reason: text('reason').notNull(),
    documentName: text('document_name'),
    documentMime: text('document_mime'),
    documentData: text('document_data'),
    status: text('status').notNull().default('pending'),
    reviewedByProfileId: integer('reviewed_by_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    reviewerRemarks: text('reviewer_remarks'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('leave_requests_student_idx').on(table.studentId),
    index('leave_requests_status_idx').on(table.status),
  ]
);

export const attendanceAuditLogs = pgTable(
  'attendance_audit_logs',
  {
    id: serial('id').primaryKey(),
    attendanceRecordId: integer('attendance_record_id').references(() => attendanceRecords.id, {
      onDelete: 'set null',
    }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'restrict' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'restrict' }),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    changedByProfileId: integer('changed_by_profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'restrict' }),
    reason: text('reason').notNull(),
    source: text('source').notNull().default('manual'),
    changedAt: timestamp('changed_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_session_idx').on(table.sessionId),
    index('audit_logs_student_idx').on(table.studentId),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    recipientProfileId: integer('recipient_profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    category: text('category').notNull().default('general'),
    title: text('title').notNull(),
    message: text('message').notNull(),
    relatedEntityType: text('related_entity_type'),
    relatedEntityId: integer('related_entity_id'),
    alertKey: text('alert_key'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notifications_recipient_idx').on(table.recipientProfileId),
    index('notifications_alert_key_idx').on(table.alertKey),
  ]
);

export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique().default('default'),
  lowAttendanceThreshold: integer('low_attendance_threshold').notNull().default(75),
  warningThreshold: integer('warning_threshold').notNull().default(80),
  goodThreshold: integer('good_threshold').notNull().default(90),
  lateGraceMinutes: integer('late_grace_minutes').notNull().default(10),
  includeExcusedInDenominator: boolean('include_excused_in_denominator').notNull().default(false),
  includeLeaveInDenominator: boolean('include_leave_in_denominator').notNull().default(false),
  qrExpirySeconds: integer('qr_expiry_seconds').notNull().default(45),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminActivityLogs = pgTable(
  'admin_activity_logs',
  {
    id: serial('id').primaryKey(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: integer('entity_id'),
    summary: text('summary').notNull(),
    metadata: text('metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('admin_activity_created_idx').on(table.createdAt)]
);

export const securityEvents = pgTable(
  'security_events',
  {
    id: serial('id').primaryKey(),
    eventType: text('event_type').notNull(),
    severity: text('severity').notNull().default('medium'),
    profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'set null' }),
    sessionId: integer('session_id').references(() => sessions.id, { onDelete: 'set null' }),
    details: text('details').notNull(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('security_events_created_idx').on(table.createdAt),
    index('security_events_type_idx').on(table.eventType),
  ]
);

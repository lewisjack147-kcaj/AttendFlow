import { db } from '../db/index.ts';
import { adminActivityLogs, securityEvents } from '../db/schema.ts';

export async function logAdminActivity(params: {
  actorProfileId?: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: number | null;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(adminActivityLogs).values({
      actorProfileId: params.actorProfileId ?? null,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      summary: params.summary,
      metadata: params.metadata ? JSON.stringify(params.metadata) : null,
    });
  } catch (error) {
    console.error('Failed to log admin activity:', error);
  }
}

export async function logSecurityEvent(params: {
  eventType: string;
  severity?: 'low' | 'medium' | 'high';
  profileId?: number | null;
  studentId?: number | null;
  sessionId?: number | null;
  details: string;
  ipAddress?: string | null;
}) {
  try {
    await db.insert(securityEvents).values({
      eventType: params.eventType,
      severity: params.severity || 'medium',
      profileId: params.profileId ?? null,
      studentId: params.studentId ?? null,
      sessionId: params.sessionId ?? null,
      details: params.details,
      ipAddress: params.ipAddress ?? null,
    });
  } catch (error) {
    console.error('Failed to log security event:', error);
  }
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

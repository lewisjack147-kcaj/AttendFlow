import { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, Activity, History, Search, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatCard,
  StatusText,
  SecondaryButton,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
  inputClass,
} from '../components/ui';

type SecurityTab = 'security' | 'admin' | 'attendance';

interface SecurityOverviewResponse {
  summary: {
    totalSecurityEvents: number;
    last24hFailedAttempts: number;
    highSeverityCount: number;
    adminActionsCount: number;
    attendanceChangesCount: number;
  };
  flaggedStudents: Array<{
    studentId: number;
    studentName: string;
    studentCode: string;
    attempts: number;
  }>;
  securityEvents: Array<{
    id: number;
    eventType: string;
    severity: string;
    studentId: number | null;
    sessionId: number | null;
    reason: string;
    ipAddress: string | null;
    createdAt: string;
    studentName: string | null;
    studentCode: string | null;
    sessionTitle: string | null;
  }>;
  adminActivityLogs: Array<{
    id: number;
    actorName: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: number | null;
    summary: string;
    createdAt: string;
  }>;
  attendanceAuditLogs: Array<{
    id: number;
    studentName: string;
    studentCode: string;
    sessionTitle: string;
    sessionDate: string;
    previousStatus: string | null;
    newStatus: string;
    source: string | null;
    changedByName: string;
    changedByRole: string;
    reason: string;
    changedAt: string;
  }>;
}

const EVENT_LABELS: Record<string, string> = {
  qr_invalid: 'Invalid QR Token',
  qr_expired: 'Expired QR Token',
  qr_revoked: 'Revoked QR Token',
  qr_unassigned: 'Unassigned Student Scan',
  qr_duplicate_attempt: 'Duplicate Check-In Attempt',
  qr_out_of_range: 'Out of Geofence Range',
  qr_location_denied: 'Location Permission Denied',
};

const SOURCE_LABELS: Record<string, { label: string; color: string }> = {
  qr: { label: 'QR Check-In', color: 'text-[#22D3EE]' },
  leave_sync: { label: 'Leave Sync', color: 'text-[#A78BFA]' },
  manual: { label: 'Manual Entry', color: 'text-[#94A3B8]' },
};

export function SecurityAuditPage() {
  const [data, setData] = useState<SecurityOverviewResponse | null>(null);
  const [tab, setTab] = useState<SecurityTab>('security');
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<SecurityOverviewResponse>('/api/security/overview');
      setData(res);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load security overview');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const q = search.trim().toLowerCase();

  const filteredSecurityEvents = (data?.securityEvents || []).filter((e) => {
    if (severityFilter !== 'all' && e.severity !== severityFilter) return false;
    if (!q) return true;
    return (
      e.eventType.toLowerCase().includes(q) ||
      e.reason.toLowerCase().includes(q) ||
      (e.studentName || '').toLowerCase().includes(q) ||
      (e.studentCode || '').toLowerCase().includes(q) ||
      (e.sessionTitle || '').toLowerCase().includes(q)
    );
  });

  const filteredAdminLogs = (data?.adminActivityLogs || []).filter((a) => {
    if (!q) return true;
    return (
      a.actorName.toLowerCase().includes(q) ||
      a.action.toLowerCase().includes(q) ||
      a.summary.toLowerCase().includes(q) ||
      a.entityType.toLowerCase().includes(q)
    );
  });

  const filteredAuditLogs = (data?.attendanceAuditLogs || []).filter((a) => {
    if (!q) return true;
    return (
      a.studentName.toLowerCase().includes(q) ||
      a.studentCode.toLowerCase().includes(q) ||
      a.sessionTitle.toLowerCase().includes(q) ||
      a.changedByName.toLowerCase().includes(q) ||
      a.reason.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Security &amp; Audit Center</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Monitor suspicious QR scan attempts, geofence rejections, administrative changes, and attendance audits
          </p>
        </div>
        <SecondaryButton onClick={loadOverview} disabled={loading} className="text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Telemetry</span>
        </SecondaryButton>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {loading && !data ? (
        <LoadingSkeleton rows={6} />
      ) : (
        data && (
          <>
            {/* KPI Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <StatCard
                label="Security Events"
                value={data.summary.totalSecurityEvents}
                subtext="Recent logged anomalies"
                accent="royal"
              />
              <StatCard
                label="Failed Attempts (24h)"
                value={data.summary.last24hFailedAttempts}
                subtext="Invalid / out-of-range scans"
                accent={data.summary.last24hFailedAttempts > 0 ? 'amber' : 'emerald'}
              />
              <StatCard
                label="High Severity"
                value={data.summary.highSeverityCount}
                subtext="Requires review"
                accent={data.summary.highSeverityCount > 0 ? 'crimson' : 'emerald'}
              />
              <StatCard
                label="Admin Actions"
                value={data.summary.adminActionsCount}
                subtext="Mutations recorded"
                accent="cyan"
              />
              <StatCard
                label="Attendance Audits"
                value={data.summary.attendanceChangesCount}
                subtext="Immutable log entries"
                accent="default"
              />
            </div>

            {/* Repeated Failed QR Attempt Watchlist */}
            {data.flaggedStudents.length > 0 && (
              <Card className="p-5 border-[#EF4444]/35 bg-[#EF4444]/5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#FCA5A5] mb-3">
                  <ShieldAlert className="w-4 h-4 text-[#EF4444]" />
                  <span>Repeated Failed QR Attempts (Last 24 Hours)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {data.flaggedStudents.map((st) => (
                    <div
                      key={st.studentId}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#101A2E] border border-[#EF4444]/25 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">{st.studentName}</div>
                        <div className="text-[#94A3B8] font-mono">{st.studentCode}</div>
                      </div>
                      <div className="font-mono font-semibold text-[#EF4444]">
                        {st.attempts} attempts
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* Tabs & Search */}
            <Card className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setTab('security')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    tab === 'security'
                      ? 'bg-[#3B82F6]/15 text-[#F8FAFC] border-[#3B82F6]/40'
                      : 'bg-[#101A2E] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Security Events ({data.securityEvents.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    tab === 'admin'
                      ? 'bg-[#3B82F6]/15 text-[#F8FAFC] border-[#3B82F6]/40'
                      : 'bg-[#101A2E] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Admin Activity ({data.adminActivityLogs.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('attendance')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    tab === 'attendance'
                      ? 'bg-[#3B82F6]/15 text-[#F8FAFC] border-[#3B82F6]/40'
                      : 'bg-[#101A2E] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Attendance Audit ({data.attendanceAuditLogs.length})</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {tab === 'security' && (
                  <select
                    aria-label="Filter by severity"
                    value={severityFilter}
                    onChange={(e) => setSeverityFilter(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg bg-[#0B1120] border border-[#1E293B] text-[#F8FAFC] focus:outline-none focus:border-[#3B82F6]"
                  >
                    <option value="all">All Severities</option>
                    <option value="high">High Severity</option>
                    <option value="medium">Medium Severity</option>
                    <option value="low">Low Severity</option>
                  </select>
                )}
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filter logs..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className={`${inputClass} pl-9 text-xs`}
                  />
                </div>
              </div>
            </Card>

            {/* Security Events Tab */}
            {tab === 'security' && (
              filteredSecurityEvents.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title="No security events match"
                  description="All QR scans and geofence verifications within your filter have succeeded cleanly."
                />
              ) : (
                <Card className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#94A3B8]">
                          <th className="py-3 px-4 font-medium">Event</th>
                          <th className="py-3 px-4 font-medium">Severity</th>
                          <th className="py-3 px-4 font-medium">Student</th>
                          <th className="py-3 px-4 font-medium">Session</th>
                          <th className="py-3 px-4 font-medium">Details</th>
                          <th className="py-3 px-4 font-medium text-right">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B]/60">
                        {filteredSecurityEvents.map((ev) => (
                          <tr key={ev.id} className="hover:bg-[#1E293B]/35">
                            <td className="py-3 px-4 font-medium text-[#F8FAFC] whitespace-nowrap">
                              {EVENT_LABELS[ev.eventType] || ev.eventType}
                            </td>
                            <td className="py-3 px-4">
                              <StatusText status={ev.severity} />
                            </td>
                            <td className="py-3 px-4">
                              {ev.studentName ? (
                                <>
                                  <div className="text-[#F8FAFC]">{ev.studentName}</div>
                                  <div className="text-[#64748B] font-mono">{ev.studentCode}</div>
                                </>
                              ) : (
                                <span className="text-[#64748B]">—</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-[#CBD5E1]">
                              {ev.sessionTitle || <span className="text-[#64748B]">—</span>}
                            </td>
                            <td className="py-3 px-4 text-[#94A3B8] max-w-sm">
                              <div>{ev.reason}</div>
                              {ev.ipAddress && (
                                <div className="text-[11px] font-mono text-[#64748B] mt-0.5">
                                  IP: {ev.ipAddress}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                              {new Date(ev.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )
            )}

            {/* Admin Activity Logs Tab */}
            {tab === 'admin' && (
              filteredAdminLogs.length === 0 ? (
                <EmptyState
                  icon={Activity}
                  title="No administrative actions recorded"
                  description="Student imports, batch assignments, session updates, leave approvals, and permission changes appear here."
                />
              ) : (
                <Card className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#94A3B8]">
                          <th className="py-3 px-4 font-medium">Actor</th>
                          <th className="py-3 px-4 font-medium">Action</th>
                          <th className="py-3 px-4 font-medium">Target</th>
                          <th className="py-3 px-4 font-medium">Summary</th>
                          <th className="py-3 px-4 font-medium text-right">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B]/60">
                        {filteredAdminLogs.map((act) => (
                          <tr key={act.id} className="hover:bg-[#1E293B]/35">
                            <td className="py-3 px-4">
                              <div className="font-medium text-[#F8FAFC]">{act.actorName}</div>
                              <div className="text-[#64748B] capitalize">{act.actorRole}</div>
                            </td>
                            <td className="py-3 px-4 font-mono text-[#22D3EE] whitespace-nowrap">
                              {act.action}
                            </td>
                            <td className="py-3 px-4 text-[#94A3B8] capitalize whitespace-nowrap">
                              {act.entityType}
                              {act.entityId ? ` #${act.entityId}` : ''}
                            </td>
                            <td className="py-3 px-4 text-[#CBD5E1] max-w-md">{act.summary}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                              {new Date(act.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )
            )}

            {/* Attendance Audit Logs Tab */}
            {tab === 'attendance' && (
              filteredAuditLogs.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="No attendance audit records"
                  description="Every attendance marking, QR check-in, leave synchronization, and correction is logged here."
                />
              ) : (
                <Card className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#94A3B8]">
                          <th className="py-3 px-4 font-medium">Student</th>
                          <th className="py-3 px-4 font-medium">Session</th>
                          <th className="py-3 px-4 font-medium">Source</th>
                          <th className="py-3 px-4 font-medium">Change</th>
                          <th className="py-3 px-4 font-medium">Changed By</th>
                          <th className="py-3 px-4 font-medium">Reason</th>
                          <th className="py-3 px-4 font-medium text-right">Changed At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B]/60">
                        {filteredAuditLogs.map((a) => {
                          const src = SOURCE_LABELS[a.source || 'manual'] || SOURCE_LABELS.manual;
                          return (
                            <tr key={a.id} className="hover:bg-[#1E293B]/35">
                              <td className="py-3 px-4">
                                <div className="font-medium text-[#F8FAFC]">{a.studentName}</div>
                                <div className="text-[#64748B] font-mono">{a.studentCode}</div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="text-[#F8FAFC]">{a.sessionTitle}</div>
                                <div className="text-[#64748B] font-mono">{a.sessionDate}</div>
                              </td>
                              <td className={`py-3 px-4 font-medium whitespace-nowrap ${src.color}`}>
                                {src.label}
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  <StatusText status={a.previousStatus || 'unmarked'} />
                                  <span className="text-[#64748B]">→</span>
                                  <StatusText status={a.newStatus} />
                                </div>
                              </td>
                              <td className="py-3 px-4 text-[#CBD5E1]">
                                {a.changedByName}{' '}
                                <span className="text-[#64748B] capitalize">({a.changedByRole})</span>
                              </td>
                              <td className="py-3 px-4 text-[#94A3B8] max-w-xs">{a.reason}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                                {new Date(a.changedAt).toLocaleString()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )
            )}
          </>
        )
      )}
    </div>
  );
}

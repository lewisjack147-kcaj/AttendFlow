import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, CheckCheck, Save, ClipboardCheck, History, QrCode } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatusText,
  PrimaryButton,
  SecondaryButton,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
  inputClass,
  labelClass,
} from '../components/ui';

type AttStatus = 'present' | 'absent' | 'late' | 'excused' | 'leave';

export function AttendancePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [sessions, setSessions] = useState<any[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    searchParams.get('sessionId') || ''
  );
  const [sessionDetail, setSessionDetail] = useState<any>(null);
  const [drafts, setDrafts] = useState<
    Record<number, { status: AttStatus; remarks: string; originalStatus: string | null }>
  >({});
  const [correctionReason, setCorrectionReason] = useState('');
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/api/sessions')
      .then((list) => {
        setSessions(list);
        if (!selectedSessionId && list.length > 0) {
          const first = list.find((s: any) => s.status !== 'cancelled') || list[0];
          setSelectedSessionId(String(first.id));
        }
      })
      .catch((err) => setError(err.message || 'Failed to load sessions'))
      .finally(() => setLoading(false));
  }, []);

  const loadRoster = async (sid: string) => {
    if (!sid) {
      setSessionDetail(null);
      return;
    }
    setLoading(true);
    try {
      const detail = await apiRequest(`/api/sessions/${sid}`);
      setSessionDetail(detail);
      const nextDrafts: Record<
        number,
        { status: AttStatus; remarks: string; originalStatus: string | null }
      > = {};
      for (const row of detail.roster) {
        const orig = row.attendance?.status || null;
        nextDrafts[row.student.id] = {
          status: (orig || 'present') as AttStatus,
          remarks: row.attendance?.remarks || '',
          originalStatus: orig,
        };
      }
      setDrafts(nextDrafts);
      setCorrectionReason('');
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load session roster');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedSessionId) {
      setSearchParams({ sessionId: selectedSessionId }, { replace: true });
      loadRoster(selectedSessionId);
    }
  }, [selectedSessionId]);

  const markAllStatus = (status: AttStatus) => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        const id = Number(key);
        next[id] = { ...next[id], status };
      }
      return next;
    });
  };

  const hasModificationsToExisting = Object.values(drafts).some(
    (d) => d.originalStatus !== null && d.originalStatus !== d.status
  );

  const handleSave = async () => {
    if (!selectedSessionId || !sessionDetail) return;
    if (hasModificationsToExisting && !correctionReason.trim()) {
      setError('Please enter a reason for modifying existing attendance records.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const entries = Object.entries(drafts).map(([studentId, d]) => ({
        studentId: Number(studentId),
        status: d.status,
        remarks: d.remarks,
        reason: d.originalStatus !== null && d.originalStatus !== d.status ? correctionReason.trim() : undefined,
        autoDetectLate: d.originalStatus === null,
      }));

      await apiRequest(`/api/sessions/${selectedSessionId}/attendance`, {
        method: 'POST',
        body: JSON.stringify({
          entries,
          reason: correctionReason.trim() || undefined,
          tzOffsetMinutes: new Date().getTimezoneOffset(),
        }),
      });
      setSuccess('Attendance saved successfully.');
      await loadRoster(selectedSessionId);
    } catch (err: any) {
      setError(err.message || 'Failed to save attendance');
    } finally {
      setSaving(false);
    }
  };

  const roster = (sessionDetail?.roster || []).filter((row: any) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      row.student.fullName.toLowerCase().includes(q) ||
      row.student.studentCode.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Manual Attendance Register</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Mark individual or bulk attendance, track late arrivals, and log audit corrections
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <SecondaryButton onClick={() => navigate('/audit-history')}>
            <History className="w-4 h-4" />
            <span>Correction History</span>
          </SecondaryButton>
          {selectedSessionId && (
            <SecondaryButton onClick={() => navigate(`/qr-attendance?sessionId=${selectedSessionId}`)}>
              <QrCode className="w-4 h-4" />
              <span>QR Check-In</span>
            </SecondaryButton>
          )}
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      <Card className="p-4 flex flex-col md:flex-row items-stretch md:items-end gap-4">
        <div className="flex-1">
          <label className={labelClass}>Select Session</label>
          <select
            value={selectedSessionId}
            onChange={(e) => setSelectedSessionId(e.target.value)}
            className={inputClass}
          >
            <option value="">Choose a session...</option>
            {sessionDetail?.session &&
              !sessions.some((s) => String(s.id) === String(sessionDetail.session.id)) && (
                <option value={String(sessionDetail.session.id)}>
                  {sessionDetail.session.sessionDate} · {sessionDetail.session.title} ({sessionDetail.session.status})
                </option>
              )}
            {sessions.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.sessionDate} · {s.title} ({s.status})
              </option>
            ))}
          </select>
        </div>
        <div className="flex-1">
          <label className={labelClass}>Search Assigned Students</label>
          <div className="relative">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter by name or student ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${inputClass} pl-9`}
            />
          </div>
        </div>
      </Card>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : !sessionDetail ? (
        <EmptyState
          icon={ClipboardCheck}
          title="Select a session"
          description="Choose a session above to view assigned students and record attendance."
        />
      ) : sessionDetail.roster.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No students assigned to this session"
          description="Edit the session to assign students before marking attendance."
        />
      ) : (
        <div className="space-y-4">
          {(sessionDetail.session.status === 'cancelled' ||
            sessionDetail.session.status === 'archived' ||
            Boolean(sessionDetail.session.archivedAt)) && (
            <AlertBanner
              variant="warning"
              message={
                sessionDetail.session.status === 'archived' || sessionDetail.session.archivedAt
                  ? 'This session is archived. Attendance history is preserved below in read-only mode.'
                  : 'This session is cancelled. New attendance cannot be recorded, and any existing history is shown read-only.'
              }
            />
          )}
          {sessionDetail.session.status !== 'cancelled' &&
            sessionDetail.session.status !== 'archived' &&
            !sessionDetail.session.archivedAt && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <SecondaryButton onClick={() => markAllStatus('present')} className="text-xs px-3 py-1.5">
                    <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Mark All Present</span>
                  </SecondaryButton>
                  <SecondaryButton onClick={() => markAllStatus('absent')} className="text-xs px-3 py-1.5">
                    <span>Mark All Absent</span>
                  </SecondaryButton>
                  <SecondaryButton onClick={() => markAllStatus('excused')} className="text-xs px-3 py-1.5">
                    <span>Mark All Excused</span>
                  </SecondaryButton>
                </div>
                <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                  {sessionDetail.session.sessionDate}
                  {sessionDetail.session.startTime ? ` · Scheduled ${sessionDetail.session.startTime}` : ''} ·{' '}
                  {sessionDetail.roster.length} students
                </div>
              </div>
            )}

          {hasModificationsToExisting && (
            <Card className="p-4 border-amber-500/40 bg-amber-950/20">
              <label className="block text-xs font-medium text-amber-300 mb-1.5">
                Audit Reason Required (you are modifying existing attendance records) *
              </label>
              <input
                type="text"
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="e.g. Student verified present in lab / Corrected wrong click"
                className={inputClass}
              />
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E293B] bg-[#0F172A] text-[#64748B]">
                    <th className="py-3 px-4 font-medium">Student ID</th>
                    <th className="py-3 px-4 font-medium">Student Name</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Check-in &amp; Late</th>
                    <th className="py-3 px-4 font-medium">Marked By</th>
                    <th className="py-3 px-4 font-medium">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]/60">
                  {roster.map((row: any) => {
                    const draft = drafts[row.student.id] || {
                      status: 'present',
                      remarks: '',
                      originalStatus: null,
                    };
                    const att = row.attendance;
                    return (
                      <tr key={row.student.id} className="hover:bg-[#1E293B]/30">
                        <td className="py-3 px-4 font-mono text-[#60A5FA] whitespace-nowrap">
                          {row.student.studentCode}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#F8FAFC]">{row.student.fullName}</div>
                          {att && <StatusText status={att.status} />}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            aria-label={`Attendance status for ${row.student.fullName}`}
                            disabled={
                              sessionDetail.session.status === 'cancelled' ||
                              sessionDetail.session.status === 'archived' ||
                              Boolean(sessionDetail.session.archivedAt)
                            }
                            value={draft.status}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [row.student.id]: {
                                  ...draft,
                                  status: e.target.value as AttStatus,
                                },
                              }))
                            }
                            className="bg-[#0B1120] border border-[#1E293B] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC] disabled:opacity-60"
                          >
                            <option value="present">Present</option>
                            <option value="late">Late</option>
                            <option value="absent">Absent</option>
                            <option value="excused">Excused</option>
                            <option value="leave">Leave</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">
                          {att?.checkInTime
                            ? new Date(att.checkInTime).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                          {att?.lateMinutes > 0 && (
                            <span className="text-amber-400 ml-2">+{att.lateMinutes}m late</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[#94A3B8]">
                          {att ? `${att.markedByName || 'Staff'} (${att.markMethod})` : 'Not marked'}
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            disabled={
                              sessionDetail.session.status === 'cancelled' ||
                              sessionDetail.session.status === 'archived' ||
                              Boolean(sessionDetail.session.archivedAt)
                            }
                            placeholder="Optional note..."
                            value={draft.remarks}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [row.student.id]: {
                                  ...draft,
                                  remarks: e.target.value,
                                },
                              }))
                            }
                            className="w-full min-w-[140px] bg-[#0B1120] border border-[#1E293B] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC] disabled:opacity-60"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {sessionDetail.session.status !== 'cancelled' &&
            sessionDetail.session.status !== 'archived' &&
            !sessionDetail.session.archivedAt && (
              <div className="flex justify-end">
                <PrimaryButton onClick={handleSave} disabled={saving}>
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving Attendance...' : 'Save Attendance'}</span>
                </PrimaryButton>
              </div>
            )}
        </div>
      )}
    </div>
  );
}

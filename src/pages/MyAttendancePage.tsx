import { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatCard,
  StatusText,
  LoadingSkeleton,
  AlertBanner,
  EmptyState,
} from '../components/ui';

export function MyAttendancePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/api/dashboard/student')
      .then((res) => setData(res))
      .catch((err) => setError(err.message || 'Failed to load attendance'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <AlertBanner variant="error" message={error} />;
  if (!data) return null;

  const { summary, recentSessions, policy } = data;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold font-display">My Attendance Records</h2>
        <p className="text-xs text-[#94A3B8] mt-1">
          Formula: (Present + Late) / Eligible Sessions · Low-attendance threshold: {policy.lowAttendanceThreshold}%
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <StatCard
          label="Overall %"
          value={summary.attendancePercentage !== null ? `${summary.attendancePercentage}%` : '—'}
          accent="royal"
        />
        <StatCard label="Present" value={summary.presentCount} accent="emerald" />
        <StatCard label="Late" value={summary.lateCount} accent="amber" />
        <StatCard label="Absent" value={summary.absentCount} accent="crimson" />
        <StatCard label="Excused / Leave" value={summary.excusedCount + summary.leaveCount} />
      </div>

      <Card className="overflow-hidden">
        {recentSessions.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={ClipboardCheck}
              title="No attendance history yet"
              description="Your attendance status for assigned sessions will appear here."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#0F172A] text-[#64748B]">
                  <th className="py-3 px-4 font-medium">Session</th>
                  <th className="py-3 px-4 font-medium">Date &amp; Time</th>
                  <th className="py-3 px-4 font-medium">Check-in</th>
                  <th className="py-3 px-4 font-medium text-right">Late Duration</th>
                  <th className="py-3 px-4 font-medium">Remarks</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {recentSessions.map((s: any) => (
                  <tr key={s.id} className="hover:bg-[#1E293B]/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#F8FAFC]">{s.title}</div>
                      <div className="text-[#64748B]">{s.sessionType}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">
                      {s.sessionDate} {s.startTime ? `· ${s.startTime}` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">
                      {s.attendance?.checkInTime
                        ? new Date(s.attendance.checkInTime).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#94A3B8]">
                      {s.attendance?.lateMinutes > 0 ? `${s.attendance.lateMinutes}m` : '—'}
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">{s.attendance?.remarks || '—'}</td>
                    <td className="py-3 px-4 text-right">
                      <StatusText status={s.attendance?.status || s.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

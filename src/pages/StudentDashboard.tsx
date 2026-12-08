import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { CalendarDays, ScanLine, FileText, CalendarRange } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatCard,
  StatusText,
  PrimaryButton,
  SecondaryButton,
  LoadingSkeleton,
  AlertBanner,
  EmptyState,
} from '../components/ui';

export function StudentDashboard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    apiRequest('/api/dashboard/student')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load student dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <AlertBanner variant="error" message={error} />;
  if (!data) return null;

  const {
    student,
    summary,
    upcomingSessionsCount,
    upcomingSessions,
    recentSessions,
    leaveHistory,
    monthlyTrend = [],
    heatmap = [],
    policy,
  } = data;

  const showLowWarning =
    summary.attendancePercentage !== null &&
    summary.attendancePercentage < policy.lowAttendanceThreshold;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">
            Welcome, {student?.fullName || 'Intern'}
          </h2>
          <p className="text-xs text-[#94A3B8] mt-1 font-mono">
            {student?.studentCode || 'Student'} · Policy: Present &amp; Late count as attended · Min {policy.lowAttendanceThreshold}%
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <SecondaryButton onClick={() => navigate('/apply-leave')}>Apply for Leave</SecondaryButton>
          <SecondaryButton onClick={() => navigate('/calendar')}>
            <CalendarRange className="w-4 h-4" />
            <span>Calendar</span>
          </SecondaryButton>
          <PrimaryButton onClick={() => navigate('/scan-qr')}>
            <ScanLine className="w-4 h-4" />
            <span>Scan QR Code</span>
          </PrimaryButton>
        </div>
      </div>

      {showLowWarning && (
        <AlertBanner
          variant="warning"
          message={`Your attendance is currently ${summary.attendancePercentage}%, below the ${policy.lowAttendanceThreshold}% minimum policy requirement.`}
        />
      )}

      {/* Attendance Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <StatCard
          label="Overall Attendance"
          value={summary.attendancePercentage !== null ? `${summary.attendancePercentage}%` : '—'}
          accent={
            summary.attendancePercentage === null
              ? 'default'
              : summary.attendancePercentage >= policy.goodThreshold
              ? 'emerald'
              : summary.attendancePercentage >= policy.lowAttendanceThreshold
              ? 'amber'
              : 'crimson'
          }
        />
        <StatCard label="Present Sessions" value={summary.presentCount} accent="emerald" />
        <StatCard label="Absent Sessions" value={summary.absentCount} accent="crimson" />
        <StatCard label="Late Sessions" value={summary.lateCount} accent="amber" />
        <StatCard label="Excused / Leave" value={summary.excusedCount + summary.leaveCount} accent="cyan" />
        <StatCard label="Upcoming Sessions" value={upcomingSessionsCount ?? 0} accent="royal" />
      </div>

      {/* Monthly Chart & Attendance Heatmap */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Monthly Attendance Trend</h3>
            <p className="text-xs text-[#94A3B8]">Your monthly present, late, and absent breakdown</p>
          </div>
          {monthlyTrend.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No attendance history yet"
              description="Your monthly attendance chart will appear once sessions are recorded."
            />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="month" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#101A2E',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Bar dataKey="present" name="Present" fill="#10B981" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="late" name="Late" fill="#F59E0B" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="absent" name="Absent" fill="#EF4444" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Personal Attendance Heatmap</h3>
              <p className="text-xs text-[#94A3B8]">Recent session days</p>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-[#94A3B8]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#10B981]" /> Present
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B]" /> Late
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#EF4444]" /> Absent
              </span>
            </div>
          </div>
          {heatmap.length === 0 ? (
            <EmptyState
              icon={CalendarRange}
              title="No active days yet"
              description="Daily attendance blocks appear here as sessions occur."
            />
          ) : (
            <div className="grid grid-cols-7 gap-2">
              {heatmap.map((d: any) => {
                const bg =
                  d.absent > 0 && d.present === 0 && d.late === 0
                    ? 'bg-[#EF4444]/80 border-[#EF4444]'
                    : d.late > 0 && d.present === 0
                    ? 'bg-[#F59E0B]/80 border-[#F59E0B]'
                    : d.present > 0 || d.late > 0
                    ? 'bg-[#10B981]/80 border-[#10B981]'
                    : d.leave > 0
                    ? 'bg-[#22D3EE]/70 border-[#22D3EE]'
                    : 'bg-[#101A2E] border-[#1E293B]';
                return (
                  <div
                    key={d.date}
                    title={`${d.date}: ${d.present} present, ${d.late} late, ${d.absent} absent, ${d.leave} leave`}
                    className={`aspect-square rounded-md border flex items-center justify-center text-[10px] font-mono tabular-nums text-white ${bg}`}
                  >
                    {d.date.slice(8)}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Upcoming + Leave Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Upcoming Sessions</h3>
            <button
              type="button"
              onClick={() => navigate('/calendar')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              Open Calendar
            </button>
          </div>
          {upcomingSessions.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No upcoming sessions"
              description="Scheduled internship sessions assigned to you will appear here."
            />
          ) : (
            <div className="divide-y divide-[#1E293B]/60">
              {upcomingSessions.map((s: any) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#F8FAFC] truncate">{s.title}</div>
                    <div className="text-[#94A3B8] font-mono tabular-nums mt-0.5">
                      {s.sessionDate}
                      {s.startTime ? ` · ${s.startTime}` : ''}
                      {s.endTime ? `–${s.endTime}` : ''} · {s.mode}
                    </div>
                  </div>
                  <StatusText status={s.attendance?.status || 'upcoming'} />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent Leave Applications</h3>
            <button
              type="button"
              onClick={() => navigate('/leave-history')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              Leave History
            </button>
          </div>
          {leaveHistory.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No leave applications"
              description="Submit a leave request whenever you need time off from scheduled sessions."
              action={<SecondaryButton onClick={() => navigate('/apply-leave')}>Apply for Leave</SecondaryButton>}
            />
          ) : (
            <div className="divide-y divide-[#1E293B]/60">
              {leaveHistory.map((lr: any) => (
                <div key={lr.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-mono tabular-nums text-[#F8FAFC]">
                      {lr.startDate} → {lr.endDate}
                    </div>
                    <div className="text-[#94A3B8] truncate mt-0.5">{lr.reason}</div>
                  </div>
                  <StatusText status={lr.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Recent Attendance History */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Personal Attendance Record</h3>
          <button
            type="button"
            onClick={() => navigate('/my-attendance')}
            className="text-xs text-[#22D3EE] hover:underline"
          >
            Full History
          </button>
        </div>
        {recentSessions.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No assigned sessions yet"
            description="Once your mentor assigns sessions to you, your attendance status per session will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] text-[#64748B]">
                  <th className="py-2.5 font-medium">Session</th>
                  <th className="py-2.5 font-medium">Date &amp; Time</th>
                  <th className="py-2.5 font-medium">Mode</th>
                  <th className="py-2.5 font-medium text-right">Late Duration</th>
                  <th className="py-2.5 font-medium text-right">Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {recentSessions.map((s: any) => (
                  <tr key={s.id} className="hover:bg-[#101A2E]">
                    <td className="py-2.5 pr-3 font-medium text-[#F8FAFC]">{s.title}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-[#94A3B8]">
                      {s.sessionDate} {s.startTime ? `· ${s.startTime}` : ''}
                    </td>
                    <td className="py-2.5 pr-3 capitalize text-[#94A3B8]">{s.mode}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#94A3B8]">
                      {s.attendance?.lateMinutes > 0 ? `${s.attendance.lateMinutes} min` : '—'}
                    </td>
                    <td className="py-2.5 text-right">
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

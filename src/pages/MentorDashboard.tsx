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
import { CalendarDays, AlertTriangle, Sparkles, BellRing } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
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

export function MentorDashboard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { pushToast } = useToast();

  useEffect(() => {
    let active = true;
    apiRequest('/api/dashboard/mentor')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load mentor dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const sendReminders = async () => {
    setSendingReminders(true);
    try {
      const res = await apiRequest<{ sessionsScanned: number; remindersSent: number }>(
        '/api/notifications/send-reminders',
        { method: 'POST' }
      );
      pushToast({
        variant: 'success',
        title: 'Session Reminders Dispatched',
        message: `Scanned ${res.sessionsScanned} upcoming session(s) and queued ${res.remindersSent} student reminder(s).`,
      });
    } catch (err: any) {
      pushToast({
        variant: 'error',
        title: 'Reminder Failed',
        message: err.message || 'Unable to send session reminders',
      });
    } finally {
      setSendingReminders(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <AlertBanner variant="error" message={error} />;
  if (!data) return null;

  const {
    stats,
    dailyTrend = [],
    smartInsights = [],
    recentSessions,
    lowAttendanceStudents,
    policy,
  } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Mentor Command Center</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Manage assigned batches, sessions, rotating QR check-ins, and student leave requests
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <PrimaryButton onClick={() => navigate('/sessions?create=1')}>Create Session</PrimaryButton>
          <SecondaryButton onClick={() => navigate('/attendance')}>Mark Attendance</SecondaryButton>
          <SecondaryButton onClick={() => navigate('/qr-attendance')}>Live QR</SecondaryButton>
          <SecondaryButton onClick={sendReminders} disabled={sendingReminders}>
            <BellRing className="w-3.5 h-3.5" />
            <span>{sendingReminders ? 'Sending...' : 'Send Reminders'}</span>
          </SecondaryButton>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard label="Assigned Students" value={stats.totalAssignedStudents} accent="royal" />
        <StatCard
          label="Sessions"
          value={stats.totalSessions}
          subtext={`${stats.sessionsToday} today · ${stats.upcomingSessions} upcoming · ${stats.completedSessions} done`}
          accent="cyan"
        />
        <StatCard
          label="Today's Present"
          value={stats.presentToday}
          subtext={`${stats.absentToday} absent today`}
          accent="emerald"
        />
        <StatCard
          label="Pending Leaves"
          value={stats.pendingLeaveCount ?? 0}
          subtext={`${stats.lateArrivalsCount ?? 0} total late check-ins`}
          accent={(stats.pendingLeaveCount ?? 0) > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label="Below Threshold"
          value={stats.studentsBelowThreshold}
          subtext={`Under ${policy.lowAttendanceThreshold}% policy`}
          accent={stats.studentsBelowThreshold > 0 ? 'crimson' : 'emerald'}
        />
      </div>

      {/* Chart + Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Assigned Session Attendance Trend</h3>
              <p className="text-xs text-[#94A3B8]">Recent check-in distribution across your sessions</p>
            </div>
            <SecondaryButton onClick={() => navigate('/reports')} className="text-xs px-3 py-1.5">
              View Reports
            </SecondaryButton>
          </div>
          {dailyTrend.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No session activity yet"
              description="Schedule and mark attendance for your sessions to see daily trends."
            />
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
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

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#22D3EE]" />
            <h3 className="text-sm font-semibold">Cohort Insights</h3>
          </div>
          <div className="space-y-2.5">
            {smartInsights.map((ins: any) => (
              <div
                key={ins.id}
                className="p-3 rounded-lg bg-[#101A2E] border border-[#1E293B] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F8FAFC]">{ins.title}</span>
                  {ins.isEstimate && (
                    <span className="text-[10px] font-mono text-[#22D3EE]">Estimate</span>
                  )}
                </div>
                <p className="text-xs text-[#94A3B8]">{ins.description}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Recent Sessions */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Recent Sessions</h3>
          <button
            type="button"
            onClick={() => navigate('/sessions')}
            className="text-xs text-[#22D3EE] hover:underline"
          >
            All Sessions
          </button>
        </div>
        {recentSessions.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No sessions assigned yet"
            description="Create a training session to track attendance for your assigned interns."
            action={<PrimaryButton onClick={() => navigate('/sessions?create=1')}>Create Session</PrimaryButton>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] text-[#64748B]">
                  <th className="py-2.5 font-medium">Session Name</th>
                  <th className="py-2.5 font-medium">Date</th>
                  <th className="py-2.5 font-medium text-right">Assigned</th>
                  <th className="py-2.5 font-medium text-right">Present</th>
                  <th className="py-2.5 font-medium text-right">Absent</th>
                  <th className="py-2.5 font-medium text-right">Attendance %</th>
                  <th className="py-2.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {recentSessions.map((s: any) => (
                  <tr
                    key={s.id}
                    onClick={() => navigate(`/attendance?sessionId=${s.id}`)}
                    className="hover:bg-[#101A2E] cursor-pointer transition-colors"
                  >
                    <td className="py-3 pr-3 font-medium text-[#F8FAFC]">{s.title}</td>
                    <td className="py-3 pr-3 font-mono tabular-nums text-[#94A3B8]">
                      {s.sessionDate}
                      {s.startTime ? ` · ${s.startTime}` : ''}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums">{s.assignedStudents}</td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-[#10B981]">
                      {s.presentStudents}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums text-[#EF4444]">
                      {s.absentStudents}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums">
                      {s.attendancePercentage !== null ? `${s.attendancePercentage}%` : '—'}
                    </td>
                    <td className="py-3 text-right">
                      <StatusText status={s.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Low Attendance Alerts */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Students Below Attendance Threshold</h3>
          <span className="text-xs text-[#94A3B8] font-mono tabular-nums">
            &lt;{policy.lowAttendanceThreshold}%
          </span>
        </div>
        {lowAttendanceStudents.length === 0 ? (
          <EmptyState
            icon={AlertTriangle}
            title="All assigned students are on track"
            description="No students currently fall below the configured low-attendance threshold."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] text-[#64748B]">
                  <th className="py-2.5 font-medium">Student</th>
                  <th className="py-2.5 font-medium">Student ID</th>
                  <th className="py-2.5 font-medium text-right">Attended</th>
                  <th className="py-2.5 font-medium text-right">Percentage</th>
                  <th className="py-2.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {lowAttendanceStudents.map((item: any) => (
                  <tr
                    key={item.student.id}
                    onClick={() => navigate(`/students/${item.student.id}`)}
                    className="hover:bg-[#101A2E] cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 font-medium">{item.student.fullName}</td>
                    <td className="py-2.5 pr-3 font-mono text-[#94A3B8]">{item.student.studentCode}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      {item.summary.attendedCount}/{item.summary.eligibleDenominator}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#EF4444]">
                      {item.summary.attendancePercentage}%
                    </td>
                    <td className="py-2.5 text-right">
                      <StatusText status={item.summary.tier} />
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

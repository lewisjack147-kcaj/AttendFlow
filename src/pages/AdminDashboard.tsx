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
import {
  CalendarDays,
  Users,
  AlertTriangle,
  FileText,
  Sparkles,
  History,
  Upload,
  ShieldAlert,
} from 'lucide-react';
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

export function AdminDashboard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    apiRequest('/api/dashboard/admin')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load admin dashboard');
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
    stats,
    overviewChart,
    batchComparison = [],
    smartInsights = [],
    recentAuditLogs = [],
    recentActivity,
    recentSessions,
    lowAttendanceStudents,
    recentLeaves,
    policy,
  } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Organization Overview</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Policy: Present &amp; Late count as attended · Threshold &lt;{policy.lowAttendanceThreshold}% triggers alerts
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SecondaryButton onClick={() => navigate('/students?import=1')}>
            <Upload className="w-3.5 h-3.5" />
            <span>Bulk Import</span>
          </SecondaryButton>
          <SecondaryButton onClick={() => navigate('/security')}>
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Security &amp; Audit</span>
          </SecondaryButton>
          <PrimaryButton onClick={() => navigate('/sessions?create=1')}>Create Session</PrimaryButton>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard
          label="Total Students"
          value={stats.totalStudents}
          subtext={`${stats.activeStudents} active · ${stats.inactiveStudents} inactive`}
          accent="royal"
        />
        <StatCard
          label="Mentors & Batches"
          value={stats.totalMentors}
          subtext={`${stats.totalBatches} internship batches`}
          accent="cyan"
        />
        <StatCard
          label="Total Sessions"
          value={stats.totalSessions}
          subtext={`${stats.todaySummary.sessionsToday} scheduled today`}
        />
        <StatCard
          label="Overall Attendance"
          value={
            stats.overallAttendancePercentage !== null
              ? `${stats.overallAttendancePercentage}%`
              : '—'
          }
          subtext={`Today: ${stats.todaySummary.present}P · ${stats.todaySummary.late}L · ${stats.todaySummary.absent}A`}
          accent={
            stats.overallAttendancePercentage === null
              ? 'default'
              : stats.overallAttendancePercentage >= policy.goodThreshold
              ? 'emerald'
              : stats.overallAttendancePercentage >= policy.lowAttendanceThreshold
              ? 'amber'
              : 'crimson'
          }
        />
        <StatCard
          label="Below Threshold"
          value={stats.belowThresholdCount ?? lowAttendanceStudents.length}
          subtext={`Under ${policy.lowAttendanceThreshold}% policy`}
          accent={(stats.belowThresholdCount ?? 0) > 0 ? 'crimson' : 'emerald'}
        />
      </div>

      {/* Smart Attendance Insights */}
      {smartInsights.length > 0 && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#22D3EE]" />
              <h3 className="text-sm font-semibold">Smart Attendance Insights</h3>
            </div>
            <SecondaryButton onClick={() => navigate('/reports')} className="text-xs px-3 py-1.5">
              Explore 10 Analytics Views
            </SecondaryButton>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {smartInsights.map((ins: any) => {
              const borderAccent =
                ins.type === 'critical'
                  ? 'border-[#EF4444]/35 bg-[#EF4444]/5'
                  : ins.type === 'warning'
                  ? 'border-[#F59E0B]/35 bg-[#F59E0B]/5'
                  : ins.type === 'positive'
                  ? 'border-[#10B981]/35 bg-[#10B981]/5'
                  : 'border-[#22D3EE]/35 bg-[#22D3EE]/5';
              return (
                <div key={ins.id} className={`p-3.5 rounded-lg border ${borderAccent} space-y-1`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F8FAFC]">{ins.title}</span>
                    {ins.isEstimate && (
                      <span className="text-[10px] font-mono text-[#22D3EE] shrink-0">Estimate</span>
                    )}
                  </div>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">{ins.description}</p>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Overview Chart + Today Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Attendance Trend</h3>
              <p className="text-xs text-[#94A3B8]">Daily distribution across recent session dates</p>
            </div>
            <SecondaryButton onClick={() => navigate('/reports')} className="text-xs px-3 py-1.5">
              Full Analytics
            </SecondaryButton>
          </div>
          {overviewChart.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No session data yet"
              description="Create batches, enroll students, and schedule sessions to visualize daily attendance trends."
              action={<PrimaryButton onClick={() => navigate('/sessions')}>Schedule First Session</PrimaryButton>}
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overviewChart}>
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
                  <Bar dataKey="excused" name="Excused/Leave" fill="#22D3EE" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Today&apos;s Attendance Summary</h3>
            <p className="text-xs text-[#94A3B8]">Real-time check-ins across today&apos;s sessions</p>
          </div>
          <div className="space-y-3 divide-y divide-[#1E293B]">
            <div className="flex items-center justify-between pt-2 text-sm">
              <span className="text-[#94A3B8]">Sessions Today</span>
              <span className="font-mono tabular-nums font-semibold">{stats.todaySummary.sessionsToday}</span>
            </div>
            <div className="flex items-center justify-between pt-3 text-sm">
              <span className="text-[#10B981]">Present</span>
              <span className="font-mono tabular-nums font-semibold">{stats.todaySummary.present}</span>
            </div>
            <div className="flex items-center justify-between pt-3 text-sm">
              <span className="text-[#F59E0B]">Late Arrivals</span>
              <span className="font-mono tabular-nums font-semibold">{stats.todaySummary.late}</span>
            </div>
            <div className="flex items-center justify-between pt-3 text-sm">
              <span className="text-[#EF4444]">Absent</span>
              <span className="font-mono tabular-nums font-semibold">{stats.todaySummary.absent}</span>
            </div>
            <div className="flex items-center justify-between pt-3 text-sm">
              <span className="text-[#22D3EE]">Excused / On Leave</span>
              <span className="font-mono tabular-nums font-semibold">{stats.todaySummary.excused}</span>
            </div>
          </div>
          <PrimaryButton onClick={() => navigate('/attendance')} className="w-full">
            Open Attendance Register
          </PrimaryButton>
        </Card>
      </div>

      {/* Batch Comparison + Recent Attendance Corrections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Batch-Wise Attendance Comparison</h3>
              <p className="text-xs text-[#94A3B8]">Average attendance rate per internship cohort</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/batches')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              Manage Batches
            </button>
          </div>
          {batchComparison.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No batches configured"
              description="Create batches to compare cohort attendance rates."
            />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={batchComparison}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="code" stroke="#64748B" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#101A2E',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Bar dataKey="attendancePercentage" name="Attendance %" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent Attendance Corrections &amp; Logs</h3>
            <button
              type="button"
              onClick={() => navigate('/audit-history')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              Full Audit Trail
            </button>
          </div>
          {recentAuditLogs.length === 0 ? (
            <EmptyState
              icon={History}
              title="No audit records yet"
              description="Initial attendance marks and manual corrections appear here."
            />
          ) : (
            <div className="divide-y divide-[#1E293B]/60">
              {recentAuditLogs.map((log: any) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#F8FAFC] truncate">
                      {log.studentName} · {log.sessionTitle}
                    </div>
                    <div className="text-[#94A3B8] truncate">
                      {log.previousStatus ? `${log.previousStatus} → ${log.newStatus}` : `Recorded ${log.newStatus}`} · {log.changedByName} · {log.source || 'manual'}
                    </div>
                  </div>
                  <StatusText status={log.newStatus} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Recent Sessions + Low Attendance Students */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent Sessions</h3>
            <button
              type="button"
              onClick={() => navigate('/sessions')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              View All
            </button>
          </div>
          {recentSessions.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No sessions created"
              description="Create daily training sessions to track attendance."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E293B] text-[#64748B]">
                    <th className="py-2.5 font-medium">Session</th>
                    <th className="py-2.5 font-medium">Date</th>
                    <th className="py-2.5 font-medium text-right">Attended</th>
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
                      <td className="py-2.5 pr-3 font-medium text-[#F8FAFC]">{s.title}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[#94A3B8]">{s.sessionDate}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {s.presentCount}/{s.assignedCount}
                        {s.attendancePercentage !== null ? ` (${s.attendancePercentage}%)` : ''}
                      </td>
                      <td className="py-2.5 text-right">
                        <StatusText status={s.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Low Attendance Alerts</h3>
            <span className="text-xs text-[#94A3B8] font-mono tabular-nums">
              Threshold &lt;{policy.lowAttendanceThreshold}%
            </span>
          </div>
          {lowAttendanceStudents.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="No low-attendance alerts"
              description="All active students with recorded sessions currently meet the attendance threshold."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E293B] text-[#64748B]">
                    <th className="py-2.5 font-medium">Student</th>
                    <th className="py-2.5 font-medium">ID</th>
                    <th className="py-2.5 font-medium text-right">Attendance</th>
                    <th className="py-2.5 font-medium text-right">Tier</th>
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

      {/* Recent Activity + Recent Leaves */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent Attendance Check-Ins</h3>
            <button
              type="button"
              onClick={() => navigate('/attendance')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              Open Register
            </button>
          </div>
          {recentActivity.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No attendance marked yet"
              description="Recent manual and QR check-ins will appear here."
            />
          ) : (
            <div className="divide-y divide-[#1E293B]/60">
              {recentActivity.map((act: any) => (
                <div key={act.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#F8FAFC] truncate">
                      {act.studentName} · <span className="font-mono text-[#94A3B8]">{act.studentCode}</span>
                    </div>
                    <div className="text-[#94A3B8] truncate">
                      {act.sessionTitle} · {act.sessionDate} · {act.markMethod === 'qr' ? 'QR Scan' : act.markMethod === 'leave_sync' ? 'Leave Sync' : 'Manual'}
                    </div>
                  </div>
                  <StatusText status={act.status} />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent Leave Requests</h3>
            <button
              type="button"
              onClick={() => navigate('/leaves')}
              className="text-xs text-[#22D3EE] hover:underline"
            >
              Review All
            </button>
          </div>
          {recentLeaves.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No leave requests"
              description="Student leave applications will appear here for review."
            />
          ) : (
            <div className="divide-y divide-[#1E293B]/60">
              {recentLeaves.map((lr: any) => (
                <div key={lr.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#F8FAFC] truncate">{lr.studentName}</div>
                    <div className="text-[#94A3B8] font-mono tabular-nums">
                      {lr.startDate} → {lr.endDate}
                    </div>
                  </div>
                  <StatusText status={lr.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

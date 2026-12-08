import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarDays } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatCard,
  StatusText,
  SecondaryButton,
  LoadingSkeleton,
  AlertBanner,
  EmptyState,
} from '../components/ui';

export function StudentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/students/${id}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load student profile');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <AlertBanner variant="error" message={error} />;
  if (!data) return null;

  const { student, batches, summary, history, leaveRequests } = data;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <SecondaryButton onClick={() => navigate(-1)} className="px-3 py-1.5 text-xs">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </SecondaryButton>
        <div>
          <h2 className="text-xl font-semibold font-display">{student.fullName}</h2>
          <p className="text-xs text-[#94A3B8] font-mono">
            {student.studentCode} · {student.email}
          </p>
        </div>
      </div>

      <Card className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div>
          <div className="text-[#64748B] mb-1">Phone Number</div>
          <div className="font-mono text-[#F8FAFC]">{student.phone || '—'}</div>
        </div>
        <div>
          <div className="text-[#64748B] mb-1">College Name</div>
          <div className="text-[#F8FAFC]">{student.collegeName || '—'}</div>
        </div>
        <div>
          <div className="text-[#64748B] mb-1">Course</div>
          <div className="text-[#F8FAFC]">{student.course || '—'}</div>
        </div>
        <div>
          <div className="text-[#64748B] mb-1">Account &amp; Batches</div>
          <div className="flex items-center gap-2 flex-wrap">
            <StatusText status={student.isActive ? 'active' : 'inactive'} />
            <span className="text-[#64748B]">·</span>
            <span className="text-[#CBD5E1]">
              {batches.length > 0 ? batches.map((b: any) => b.name).join(', ') : 'No batches'}
            </span>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <StatCard
          label="Attendance %"
          value={summary.attendancePercentage !== null ? `${summary.attendancePercentage}%` : '—'}
          accent="royal"
        />
        <StatCard label="Present" value={summary.presentCount} accent="emerald" />
        <StatCard label="Late" value={summary.lateCount} accent="amber" />
        <StatCard label="Absent" value={summary.absentCount} accent="crimson" />
        <StatCard label="Excused / Leave" value={summary.excusedCount + summary.leaveCount} />
      </div>

      <Card className="p-5 space-y-4">
        <h3 className="text-sm font-semibold">Session Attendance History</h3>
        {history.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No session history"
            description="No internship sessions have been assigned to this student yet."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] text-[#64748B]">
                  <th className="py-2.5 font-medium">Session</th>
                  <th className="py-2.5 font-medium">Date</th>
                  <th className="py-2.5 font-medium">Method</th>
                  <th className="py-2.5 font-medium text-right">Late</th>
                  <th className="py-2.5 font-medium">Remarks</th>
                  <th className="py-2.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {history.map(({ session, attendance }: any) => (
                  <tr key={session.id}>
                    <td className="py-2.5 pr-3 font-medium text-[#F8FAFC]">{session.title}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-[#94A3B8]">
                      {session.sessionDate}
                      {session.startTime ? ` · ${session.startTime}` : ''}
                    </td>
                    <td className="py-2.5 pr-3 text-[#94A3B8] capitalize">
                      {attendance ? attendance.markMethod.replace('_', ' ') : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#94A3B8]">
                      {attendance?.lateMinutes > 0 ? `${attendance.lateMinutes}m` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-[#94A3B8]">{attendance?.remarks || '—'}</td>
                    <td className="py-2.5 text-right">
                      <StatusText status={attendance?.status || session.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {leaveRequests.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold">Leave History</h3>
          <div className="divide-y divide-[#1E293B]/60 text-xs">
            {leaveRequests.map((lr: any) => (
              <div key={lr.id} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <div className="font-mono text-[#F8FAFC]">
                    {lr.startDate} → {lr.endDate}
                  </div>
                  <div className="text-[#94A3B8] mt-0.5">{lr.reason}</div>
                </div>
                <StatusText status={lr.status} />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { History, Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatusText,
  LoadingSkeleton,
  AlertBanner,
  EmptyState,
  inputClass,
} from '../components/ui';

export function AuditHistoryPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/api/attendance/audit')
      .then((res) => setLogs(res))
      .catch((err) => setError(err.message || 'Failed to load audit history'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = logs.filter((l) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      l.studentName.toLowerCase().includes(q) ||
      l.studentCode.toLowerCase().includes(q) ||
      l.sessionTitle.toLowerCase().includes(q) ||
      l.reason.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold font-display">Attendance Correction History</h2>
        <p className="text-xs text-[#94A3B8] mt-1">
          Immutable audit log preserving every attendance modification, reason, and reviewer timestamp
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      <Card className="p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by student, session, or reason..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
      </Card>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={History}
          title="No attendance corrections logged"
          description="Whenever a mentor or admin updates an existing attendance status, the full before/after change and reason appear here."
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
                  <th className="py-3 px-4 font-medium">Original Status</th>
                  <th className="py-3 px-4 font-medium">Updated Status</th>
                  <th className="py-3 px-4 font-medium">Changed By</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium text-right">Changed At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {filtered.map((l) => {
                  const sourceLabel =
                    l.source === 'qr'
                      ? 'QR Check-In'
                      : l.source === 'leave_sync'
                      ? 'Leave Sync'
                      : 'Manual';
                  const sourceColor =
                    l.source === 'qr'
                      ? 'text-[#22D3EE]'
                      : l.source === 'leave_sync'
                      ? 'text-[#A78BFA]'
                      : 'text-[#94A3B8]';
                  return (
                    <tr key={l.id} className="hover:bg-[#1E293B]/35">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#F8FAFC]">{l.studentName}</div>
                        <div className="text-[#64748B] font-mono">{l.studentCode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[#F8FAFC]">{l.sessionTitle}</div>
                        <div className="text-[#64748B] font-mono">{l.sessionDate}</div>
                      </td>
                      <td className={`py-3 px-4 font-medium whitespace-nowrap ${sourceColor}`}>
                        {sourceLabel}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={l.previousStatus || 'unmarked'} />
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={l.newStatus} />
                      </td>
                      <td className="py-3 px-4 text-[#CBD5E1]">
                        {l.changedByName} <span className="text-[#64748B] capitalize">({l.changedByRole})</span>
                      </td>
                      <td className="py-3 px-4 text-[#CBD5E1] max-w-xs">{l.reason}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                        {new Date(l.changedAt).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { FileText, Upload, Check, X, Download, Ban } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import {
  Card,
  StatusText,
  PrimaryButton,
  SecondaryButton,
  DangerButton,
  Modal,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
  inputClass,
  labelClass,
} from '../components/ui';

export function LeavesPage({ mode }: { mode?: 'apply' | 'history' | 'manage' }) {
  const { me } = useAuth();
  const isStaff = me?.effectiveRole === 'admin' || me?.effectiveRole === 'mentor';
  const effectiveMode = mode || (isStaff ? 'manage' : 'history');

  const [leaves, setLeaves] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Student Apply Form
  const [form, setForm] = useState({
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: '',
    documentName: '',
    documentMime: '',
    documentData: '',
  });
  const [submitting, setSubmitting] = useState(false);

  // Review Modal
  const [reviewing, setReviewing] = useState<any | null>(null);
  const [reviewerRemarks, setReviewerRemarks] = useState('');
  const [reviewingSaving, setReviewingSaving] = useState(false);

  const loadLeaves = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/leave-requests');
      setLeaves(res);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load leave requests');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLeaves();
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      setError('Supporting document must be smaller than 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({
        ...prev,
        documentName: file.name,
        documentMime: file.type,
        documentData: String(reader.result || ''),
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest('/api/leave-requests', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setSuccess('Leave application submitted successfully.');
      setForm({
        startDate: new Date().toISOString().slice(0, 10),
        endDate: new Date().toISOString().slice(0, 10),
        reason: '',
        documentName: '',
        documentMime: '',
        documentData: '',
      });
      await loadLeaves();
    } catch (err: any) {
      setError(err.message || 'Failed to submit leave request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: number) => {
    try {
      await apiRequest(`/api/leave-requests/${id}/cancel`, { method: 'PATCH' });
      setSuccess('Pending leave request cancelled.');
      await loadLeaves();
    } catch (err: any) {
      setError(err.message || 'Failed to cancel leave request');
    }
  };

  const handleReview = async (decision: 'approved' | 'rejected') => {
    if (!reviewing) return;
    setReviewingSaving(true);
    setError(null);
    try {
      await apiRequest(`/api/leave-requests/${reviewing.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewerRemarks }),
      });
      setSuccess(`Leave request ${decision}.`);
      setReviewing(null);
      setReviewerRemarks('');
      await loadLeaves();
    } catch (err: any) {
      setError(err.message || 'Failed to process review');
    } finally {
      setReviewingSaving(false);
    }
  };

  const downloadDocument = async (id: number) => {
    try {
      const doc = await apiRequest(`/api/leave-requests/${id}/document`);
      const a = document.createElement('a');
      a.href = doc.documentData;
      a.download = doc.documentName || 'supporting-document';
      a.click();
    } catch (err: any) {
      setError(err.message || 'Failed to load document');
    }
  };

  const filtered = leaves.filter((l) => statusFilter === 'all' || l.status === statusFilter);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold font-display">
          {effectiveMode === 'apply'
            ? 'Apply for Leave'
            : effectiveMode === 'history'
            ? 'My Leave History'
            : 'Leave Management'}
        </h2>
        <p className="text-xs text-[#94A3B8] mt-1">
          {isStaff
            ? 'Review student leave applications and sync approved leaves with eligible sessions'
            : 'Submit leave requests with optional supporting documents and track review status'}
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      {!isStaff && effectiveMode === 'apply' && (
        <Card className="p-6 max-w-2xl">
          <form onSubmit={handleApply} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Start Date *</label>
                <input
                  type="date"
                  required
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>End Date *</label>
                <input
                  type="date"
                  required
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Leave Reason *</label>
              <textarea
                rows={3}
                required
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="Explain the reason for your leave..."
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Supporting Document (Optional, PDF/Image &lt; 1 MB)</label>
              <label className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0B1120] border border-dashed border-[#334155] text-xs text-[#94A3B8] hover:border-[#3B82F6] cursor-pointer">
                <Upload className="w-4 h-4 text-[#60A5FA]" />
                <span>{form.documentName || 'Choose a file to attach...'}</span>
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex justify-end pt-2">
              <PrimaryButton type="submit" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Submit Leave Request'}
              </PrimaryButton>
            </div>
          </form>
        </Card>
      )}

      {/* Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-[#111827] border border-[#1E293B] rounded-lg w-fit">
        {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
              statusFilter === st
                ? 'bg-[#2563EB] text-white'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No leave requests found"
          description={
            isStaff
              ? 'No student leave requests match the selected status filter.'
              : 'You have no leave requests matching this filter.'
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#0F172A] text-[#64748B]">
                  {isStaff && <th className="py-3 px-4 font-medium">Student</th>}
                  <th className="py-3 px-4 font-medium">Leave Dates</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium">Document</th>
                  <th className="py-3 px-4 font-medium">Reviewer Remarks</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {filtered.map((lr) => (
                  <tr key={lr.id} className="hover:bg-[#1E293B]/40">
                    {isStaff && (
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#F8FAFC]">{lr.studentName}</div>
                        <div className="text-[#64748B] font-mono">{lr.studentCode}</div>
                      </td>
                    )}
                    <td className="py-3 px-4 font-mono tabular-nums text-[#F8FAFC] whitespace-nowrap">
                      {lr.startDate} → {lr.endDate}
                    </td>
                    <td className="py-3 px-4 text-[#CBD5E1] max-w-xs">{lr.reason}</td>
                    <td className="py-3 px-4">
                      {lr.hasDocument ? (
                        <button
                          type="button"
                          onClick={() => downloadDocument(lr.id)}
                          className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{lr.documentName || 'View File'}</span>
                        </button>
                      ) : (
                        <span className="text-[#64748B]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">{lr.reviewerRemarks || '—'}</td>
                    <td className="py-3 px-4 text-right">
                      <StatusText status={lr.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      {isStaff && lr.status === 'pending' && (
                        <SecondaryButton
                          onClick={() => {
                            setReviewing(lr);
                            setReviewerRemarks('');
                          }}
                          className="text-xs px-3 py-1"
                        >
                          Review
                        </SecondaryButton>
                      )}
                      {!isStaff && lr.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => handleCancel(lr.id)}
                          className="inline-flex items-center gap-1 text-rose-400 hover:underline"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(reviewing)}
        onClose={() => setReviewing(null)}
        title="Review Leave Application"
      >
        {reviewing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[#64748B]">Student</div>
                <div className="font-medium text-[#F8FAFC] mt-0.5">{reviewing.studentName}</div>
              </div>
              <div>
                <div className="text-[#64748B]">Dates</div>
                <div className="font-mono text-[#F8FAFC] mt-0.5">
                  {reviewing.startDate} → {reviewing.endDate}
                </div>
              </div>
            </div>
            <div>
              <div className="text-[#64748B] mb-1">Reason</div>
              <div className="p-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-[#CBD5E1]">
                {reviewing.reason}
              </div>
            </div>
            <div>
              <label className={labelClass}>Reviewer Remarks (Optional)</label>
              <textarea
                rows={2}
                value={reviewerRemarks}
                onChange={(e) => setReviewerRemarks(e.target.value)}
                placeholder="Add approval or rejection notes..."
                className={inputClass}
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <DangerButton onClick={() => handleReview('rejected')} disabled={reviewingSaving}>
                <X className="w-3.5 h-3.5" />
                <span>Reject</span>
              </DangerButton>
              <PrimaryButton onClick={() => handleReview('approved')} disabled={reviewingSaving}>
                <Check className="w-3.5 h-3.5" />
                <span>Approve Leave</span>
              </PrimaryButton>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

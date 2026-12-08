import React, { useEffect, useState } from 'react';
import { Plus, Layers, Edit2, Eye } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import {
  Card,
  StatusText,
  PrimaryButton,
  SecondaryButton,
  Modal,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
  inputClass,
  labelClass,
} from '../components/ui';

export function BatchesPage() {
  const { me } = useAuth();
  const isAdmin = me?.effectiveRole === 'admin';

  const [batches, setBatches] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [mentors, setMentors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [detailBatch, setDetailBatch] = useState<any | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    code: '',
    description: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    isActive: true,
    studentIds: [] as number[],
    mentorIds: [] as number[],
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const reqs: Promise<any>[] = [apiRequest('/api/batches')];
      if (isAdmin) {
        reqs.push(apiRequest('/api/students'), apiRequest('/api/mentors'));
      }
      const [bRes, sRes, mRes] = await Promise.all(reqs);
      setBatches(bRes);
      if (sRes) setStudents(sRes);
      if (mRes) setMentors(mRes);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load batches');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [isAdmin]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      code: '',
      description: '',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '',
      isActive: true,
      studentIds: [],
      mentorIds: [],
    });
    setModalOpen(true);
  };

  const openEdit = (b: any) => {
    setEditing(b);
    setForm({
      name: b.name,
      code: b.code,
      description: b.description || '',
      startDate: b.startDate,
      endDate: b.endDate || '',
      isActive: b.isActive,
      studentIds: (b.students || []).map((s: any) => s.id),
      mentorIds: (b.mentors || []).map((m: any) => m.id),
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await apiRequest(`/api/batches/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        setSuccess(`Updated batch ${form.name}`);
      } else {
        await apiRequest('/api/batches', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setSuccess(`Created batch ${form.name}`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to save batch');
    } finally {
      setSaving(false);
    }
  };

  const toggleId = (field: 'studentIds' | 'mentorIds', id: number) => {
    setForm((prev) => ({
      ...prev,
      [field]: prev[field].includes(id)
        ? prev[field].filter((x) => x !== id)
        : [...prev[field], id],
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Internship Batches</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Organize cohorts, assign mentors and interns, and monitor batch-wise attendance
          </p>
        </div>
        {isAdmin && (
          <PrimaryButton onClick={openCreate}>
            <Plus className="w-4 h-4" />
            <span>Create Batch</span>
          </PrimaryButton>
        )}
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : batches.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No internship batches yet"
          description="Create your first internship batch to group students and mentors together."
          action={isAdmin ? <PrimaryButton onClick={openCreate}>Create First Batch</PrimaryButton> : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {batches.map((b) => (
            <Card key={b.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-[#60A5FA]">{b.code}</div>
                    <h3 className="text-base font-semibold text-[#F8FAFC] mt-0.5">{b.name}</h3>
                  </div>
                  <StatusText status={b.isActive ? 'active' : 'inactive'} />
                </div>
                {b.description && <p className="text-xs text-[#94A3B8] line-clamp-2">{b.description}</p>}
                <div className="text-xs text-[#64748B] font-mono tabular-nums">
                  {b.startDate} {b.endDate ? `→ ${b.endDate}` : '· Ongoing'}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#1E293B] text-xs">
                <div>
                  <div className="text-[#64748B]">Students</div>
                  <div className="font-mono tabular-nums font-semibold text-sm mt-0.5">{b.studentCount}</div>
                </div>
                <div>
                  <div className="text-[#64748B]">Mentors</div>
                  <div className="font-mono tabular-nums font-semibold text-sm mt-0.5">{b.mentorCount}</div>
                </div>
                <div>
                  <div className="text-[#64748B]">Attendance</div>
                  <div className="font-mono tabular-nums font-semibold text-sm mt-0.5 text-[#60A5FA]">
                    {b.attendancePercentage !== null ? `${b.attendancePercentage}%` : '—'}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <SecondaryButton onClick={() => setDetailBatch(b)} className="text-xs px-3 py-1.5">
                  <Eye className="w-3.5 h-3.5" />
                  <span>Details</span>
                </SecondaryButton>
                {isAdmin && (
                  <SecondaryButton onClick={() => openEdit(b)} className="text-xs px-3 py-1.5">
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </SecondaryButton>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Batch Detail Modal */}
      <Modal
        open={Boolean(detailBatch)}
        onClose={() => setDetailBatch(null)}
        title={detailBatch ? `${detailBatch.name} (${detailBatch.code})` : 'Batch Details'}
      >
        {detailBatch && (
          <div className="space-y-4 text-xs">
            <div className="text-[#94A3B8]">{detailBatch.description || 'No description provided.'}</div>
            <div>
              <h4 className="font-semibold text-[#F8FAFC] mb-2">
                Assigned Mentors ({detailBatch.mentors.length})
              </h4>
              {detailBatch.mentors.length === 0 ? (
                <p className="text-[#64748B]">No mentors assigned.</p>
              ) : (
                <ul className="space-y-1 text-[#CBD5E1]">
                  {detailBatch.mentors.map((m: any) => (
                    <li key={m.id}>
                      {m.fullName} · <span className="font-mono text-[#64748B]">{m.mentorCode}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4 className="font-semibold text-[#F8FAFC] mb-2">
                Enrolled Students ({detailBatch.students.length})
              </h4>
              {detailBatch.students.length === 0 ? (
                <p className="text-[#64748B]">No students enrolled.</p>
              ) : (
                <ul className="space-y-1 max-h-48 overflow-y-auto text-[#CBD5E1]">
                  {detailBatch.students.map((s: any) => (
                    <li key={s.id}>
                      {s.fullName} · <span className="font-mono text-[#64748B]">{s.studentCode}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Edit Batch Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Batch' : 'Create Internship Batch'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Batch Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Summer Engineering 2026"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Batch Code (auto if blank)</label>
              <input
                type="text"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="BATCH-2026-A"
                className={inputClass}
              />
            </div>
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
              <label className={labelClass}>End Date</label>
              <input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Assign Mentors</label>
              <div className="max-h-36 overflow-y-auto p-2 rounded-lg bg-[#0B1120] border border-[#1E293B] space-y-1.5">
                {mentors.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No mentors available</p>
                ) : (
                  mentors.map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.mentorIds.includes(m.id)}
                        onChange={() => toggleId('mentorIds', m.id)}
                      />
                      <span className="truncate">{m.fullName}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
            <div>
              <label className={labelClass}>Assign Students</label>
              <div className="max-h-36 overflow-y-auto p-2 rounded-lg bg-[#0B1120] border border-[#1E293B] space-y-1.5">
                {students.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No students available</p>
                ) : (
                  students.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.studentIds.includes(s.id)}
                        onChange={() => toggleId('studentIds', s.id)}
                      />
                      <span className="truncate">
                        {s.fullName} ({s.studentCode})
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            <span>Batch Active</span>
          </label>

          <div className="flex justify-end gap-3 pt-2">
            <SecondaryButton onClick={() => setModalOpen(false)}>Cancel</SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Batch'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Plus, UserCheck, Edit2, Power, Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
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

export function MentorsPage() {
  const [mentors, setMentors] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    mentorCode: '',
    fullName: '',
    email: '',
    phone: '',
    department: '',
    specialization: '',
    batchIds: [] as number[],
    isActive: true,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [mRes, bRes] = await Promise.all([
        apiRequest('/api/mentors'),
        apiRequest('/api/batches'),
      ]);
      setMentors(mRes);
      setBatches(bRes);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load mentors');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      mentorCode: '',
      fullName: '',
      email: '',
      phone: '',
      department: '',
      specialization: '',
      batchIds: [],
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (m: any) => {
    setEditing(m);
    setForm({
      mentorCode: m.mentorCode || '',
      fullName: m.fullName || '',
      email: m.email || '',
      phone: m.phone || '',
      department: m.department || '',
      specialization: m.specialization || '',
      batchIds: (m.batches || []).map((b: any) => b.id),
      isActive: m.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await apiRequest(`/api/mentors/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        setSuccess(`Updated mentor ${form.fullName}`);
      } else {
        await apiRequest('/api/mentors', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setSuccess(`Added mentor ${form.fullName}`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to save mentor');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (m: any) => {
    try {
      await apiRequest(`/api/mentors/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !m.isActive }),
      });
      setSuccess(`${m.fullName} is now ${!m.isActive ? 'active' : 'inactive'}`);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update mentor status');
    }
  };

  const toggleBatch = (id: number) => {
    setForm((prev) => ({
      ...prev,
      batchIds: prev.batchIds.includes(id)
        ? prev.batchIds.filter((x) => x !== id)
        : [...prev.batchIds, id],
    }));
  };

  const filtered = mentors.filter((m) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      m.fullName.toLowerCase().includes(q) ||
      m.mentorCode.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Mentor Management</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Add mentors, assign them to internship batches, and manage account access
          </p>
        </div>
        <PrimaryButton onClick={openCreate}>
          <Plus className="w-4 h-4" />
          <span>Add Mentor</span>
        </PrimaryButton>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      <Card className="p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search mentors by name, code, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
      </Card>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={UserCheck}
          title="No mentors added yet"
          description="Add mentors and assign them to batches so they can schedule sessions and mark attendance."
          action={<PrimaryButton onClick={openCreate}>Add First Mentor</PrimaryButton>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#0F172A] text-[#64748B]">
                  <th className="py-3 px-4 font-medium">Code</th>
                  <th className="py-3 px-4 font-medium">Mentor</th>
                  <th className="py-3 px-4 font-medium">Department / Specialization</th>
                  <th className="py-3 px-4 font-medium">Assigned Batches</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-[#1E293B]/40">
                    <td className="py-3 px-4 font-mono text-[#60A5FA]">{m.mentorCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#F8FAFC]">{m.fullName}</div>
                      <div className="text-[#64748B]">{m.email}</div>
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">
                      <div>{m.department || '—'}</div>
                      <div className="text-[#64748B]">{m.specialization || ''}</div>
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">
                      {(m.batches || []).length > 0
                        ? m.batches.map((b: any) => b.name).join(' · ')
                        : 'Unassigned'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <StatusText status={m.isActive ? 'active' : 'inactive'} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(m)}
                          className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
                          title="Edit mentor"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleActive(m)}
                          className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
                          title={m.isActive ? 'Deactivate' : 'Activate'}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Mentor' : 'Add New Mentor'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Mentor Code (auto if blank)</label>
              <input
                type="text"
                value={form.mentorCode}
                onChange={(e) => setForm({ ...form, mentorCode: e.target.value })}
                placeholder="MNT-001"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Full Name *</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Google Email *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Phone</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Department</label>
              <input
                type="text"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Specialization</label>
              <input
                type="text"
                value={form.specialization}
                onChange={(e) => setForm({ ...form, specialization: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Assign Batches</label>
            {batches.length === 0 ? (
              <p className="text-xs text-[#64748B]">No batches available yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 rounded-lg bg-[#0B1120] border border-[#1E293B]">
                {batches.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.batchIds.includes(b.id)}
                      onChange={() => toggleBatch(b.id)}
                    />
                    <span className="truncate">{b.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            <span>Mentor Active</span>
          </label>

          <div className="flex justify-end gap-3 pt-2">
            <SecondaryButton onClick={() => setModalOpen(false)}>Cancel</SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Mentor'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

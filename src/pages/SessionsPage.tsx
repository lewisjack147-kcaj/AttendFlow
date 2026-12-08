import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  CalendarDays,
  Copy,
  Edit2,
  Ban,
  Archive,
  ClipboardCheck,
  QrCode,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  Card,
  StatusText,
  PrimaryButton,
  SecondaryButton,
  Modal,
  ConfirmDialog,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
  inputClass,
  labelClass,
} from '../components/ui';

const SESSION_TYPES = [
  'Regular Internship Session',
  'Morning Yoga Session',
  'AI/ML Training',
  'Technical Training',
  'Communication Skills',
  'Special Workshop',
];

export function SessionsPage() {
  const { me } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isStaff = me?.effectiveRole === 'admin' || me?.effectiveRole === 'mentor';

  const [sessions, setSessions] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [mentors, setMentors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [detailSession, setDetailSession] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [capturingGeo, setCapturingGeo] = useState(false);

  const [actionTarget, setActionTarget] = useState<{
    session: any;
    action: 'cancel' | 'archive';
  } | null>(null);
  const [processingAction, setProcessingAction] = useState(false);

  const [form, setForm] = useState({
    title: '',
    sessionType: 'Regular Internship Session',
    customType: '',
    description: '',
    sessionDate: new Date().toISOString().slice(0, 10),
    startTime: '10:00',
    endTime: '11:30',
    mode: 'offline' as 'online' | 'offline',
    locationOrLink: '',
    batchId: '',
    mentorId: '',
    selectionMode: 'all_active' as 'all_active' | 'batch' | 'selected',
    studentIds: [] as number[],
    isEligible: true,
    requireLocation: false,
    locationLat: '',
    locationLng: '',
    allowedRadiusMeters: 150,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const reqs: Promise<any>[] = [apiRequest('/api/sessions?includeArchived=true')];
      if (isStaff) {
        reqs.push(apiRequest('/api/batches'), apiRequest('/api/students'));
        if (me?.effectiveRole === 'admin') reqs.push(apiRequest('/api/mentors'));
      }
      const [sRes, bRes, stRes, mRes] = await Promise.all(reqs);
      setSessions(sRes);
      if (bRes) setBatches(bRes);
      if (stRes) setStudents(stRes);
      if (mRes) setMentors(mRes);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load sessions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [isStaff]);

  useEffect(() => {
    if (searchParams.get('create') === '1' && isStaff) {
      openCreate();
    }
  }, [searchParams, isStaff]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      title: '',
      sessionType: 'Regular Internship Session',
      customType: '',
      description: '',
      sessionDate: new Date().toISOString().slice(0, 10),
      startTime: '10:00',
      endTime: '11:30',
      mode: 'offline',
      locationOrLink: '',
      batchId: '',
      mentorId: '',
      selectionMode: 'all_active',
      studentIds: [],
      isEligible: true,
      requireLocation: false,
      locationLat: '',
      locationLng: '',
      allowedRadiusMeters: 150,
    });
    setModalOpen(true);
  };

  const openEdit = (s: any) => {
    setEditing(s);
    const isKnownType = SESSION_TYPES.includes(s.sessionType);
    setForm({
      title: s.title,
      sessionType: isKnownType ? s.sessionType : '__custom__',
      customType: isKnownType ? '' : s.sessionType,
      description: s.description || '',
      sessionDate: s.sessionDate,
      startTime: s.startTime || '',
      endTime: s.endTime || '',
      mode: s.mode || 'offline',
      locationOrLink: s.locationOrLink || '',
      batchId: s.batchId ? String(s.batchId) : '',
      mentorId: s.mentorId ? String(s.mentorId) : '',
      selectionMode: 'selected',
      studentIds: s.assignedStudentIds || [],
      isEligible: s.isEligible !== false,
      requireLocation: Boolean(s.requireLocation),
      locationLat: s.locationLat != null ? String(s.locationLat) : '',
      locationLng: s.locationLng != null ? String(s.locationLng) : '',
      allowedRadiusMeters: s.allowedRadiusMeters || 150,
    });
    setModalOpen(true);
  };

  const captureCurrentCoordinates = () => {
    if (!navigator.geolocation) {
      pushToast({ variant: 'error', message: 'Geolocation is not supported by your browser.' });
      return;
    }
    setCapturingGeo(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          locationLat: pos.coords.latitude.toFixed(6),
          locationLng: pos.coords.longitude.toFixed(6),
        }));
        setCapturingGeo(false);
        pushToast({ variant: 'success', message: 'Venue coordinates captured.' });
      },
      (err) => {
        setCapturingGeo(false);
        pushToast({
          variant: 'error',
          message: err.message || 'Location permission denied. Enter coordinates manually.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const finalType =
      form.sessionType === '__custom__'
        ? form.customType.trim() || 'Custom Session'
        : form.sessionType;

    try {
      const payload = {
        title: form.title,
        sessionType: finalType,
        description: form.description,
        sessionDate: form.sessionDate,
        startTime: form.startTime,
        endTime: form.endTime,
        mode: form.mode,
        locationOrLink: form.locationOrLink,
        batchId: form.batchId ? Number(form.batchId) : null,
        mentorId: form.mentorId ? Number(form.mentorId) : null,
        selectionMode: form.selectionMode,
        studentIds: form.selectionMode === 'selected' ? form.studentIds : undefined,
        isEligible: form.isEligible,
        requireLocation: form.mode === 'offline' ? form.requireLocation : false,
        locationLat: form.requireLocation && form.locationLat ? Number(form.locationLat) : undefined,
        locationLng: form.requireLocation && form.locationLng ? Number(form.locationLng) : undefined,
        allowedRadiusMeters: Number(form.allowedRadiusMeters) || 150,
      };

      if (editing) {
        await apiRequest(`/api/sessions/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        pushToast({ variant: 'success', message: `Updated session "${form.title}"` });
      } else {
        await apiRequest('/api/sessions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast({ variant: 'success', message: `Created session "${form.title}"` });
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to save session');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkCompleted = async (s: any) => {
    try {
      await apiRequest(`/api/sessions/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'completed' }),
      });
      pushToast({ variant: 'success', message: `Session "${s.title}" marked as completed` });
      await loadData();
    } catch (err: any) {
      pushToast({ variant: 'error', message: err.message || 'Failed to update session status' });
    }
  };

  const handleDuplicate = async (s: any) => {
    try {
      await apiRequest(`/api/sessions/${s.id}/duplicate`, {
        method: 'POST',
        body: JSON.stringify({ sessionDate: s.sessionDate }),
      });
      pushToast({ variant: 'success', message: `Duplicated "${s.title}"` });
      await loadData();
    } catch (err: any) {
      pushToast({ variant: 'error', message: err.message || 'Failed to duplicate session' });
    }
  };

  const confirmSessionAction = async () => {
    if (!actionTarget) return;
    setProcessingAction(true);
    try {
      const endpoint =
        actionTarget.action === 'archive'
          ? `/api/sessions/${actionTarget.session.id}/archive`
          : `/api/sessions/${actionTarget.session.id}/cancel`;
      await apiRequest(endpoint, { method: 'POST' });
      pushToast({
        variant: 'success',
        message:
          actionTarget.action === 'archive'
            ? `Archived "${actionTarget.session.title}" — attendance and audit history preserved.`
            : `Cancelled "${actionTarget.session.title}" — attendance and audit history preserved.`,
      });
      setActionTarget(null);
      await loadData();
    } catch (err: any) {
      pushToast({
        variant: 'error',
        message: err.message || `Unable to ${actionTarget.action} session`,
      });
      setActionTarget(null);
    } finally {
      setProcessingAction(false);
    }
  };

  const toggleStudent = (id: number) => {
    setForm((prev) => ({
      ...prev,
      studentIds: prev.studentIds.includes(id)
        ? prev.studentIds.filter((x) => x !== id)
        : [...prev.studentIds, id],
    }));
  };

  const allTypes = Array.from(new Set([...SESSION_TYPES, ...sessions.map((s) => s.sessionType)]));

  const filtered = sessions.filter((s) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.sessionType.toLowerCase().includes(q);
    const matchDate = !dateFilter || s.sessionDate === dateFilter;
    const matchType = typeFilter === 'all' || s.sessionType === typeFilter;
    const isArchived = s.status === 'archived' || Boolean(s.archivedAt);
    const matchStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === 'active'
        ? !isArchived
        : statusFilter === 'archived'
        ? isArchived
        : s.status === statusFilter && !isArchived;
    return matchSearch && matchDate && matchType && matchStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">
            {isStaff ? 'Session Management' : 'My Assigned Sessions'}
          </h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Independent session attendance tracking with optional geofence verification for offline sessions
          </p>
        </div>
        {isStaff && (
          <PrimaryButton onClick={openCreate}>
            <Plus className="w-4 h-4" />
            <span>Create Session</span>
          </PrimaryButton>
        )}
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {/* Filters */}
      <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by session name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
        <input
          type="date"
          aria-label="Filter by date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className={inputClass}
        />
        <select
          aria-label="Filter by session type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className={inputClass}
        >
          <option value="all">All Session Types</option>
          {allTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={inputClass}
        >
          <option value="active">Active (Excl. Archived)</option>
          <option value="upcoming">Upcoming</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="archived">Archived</option>
          <option value="all">All (Incl. Archived)</option>
        </select>
      </Card>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No sessions match your filters"
          description={
            isStaff
              ? 'Create a session for training, workshops, or daily standups.'
              : 'No internship sessions are assigned to you yet.'
          }
          action={isStaff ? <PrimaryButton onClick={openCreate}>Create Session</PrimaryButton> : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                  <th className="py-3 px-4 font-medium">Session</th>
                  <th className="py-3 px-4 font-medium">Date &amp; Time</th>
                  <th className="py-3 px-4 font-medium">Mode / Batch</th>
                  <th className="py-3 px-4 font-medium text-right">
                    {isStaff ? 'Attendance' : 'My Status'}
                  </th>
                  <th className="py-3 px-4 font-medium text-right">Session Status</th>
                  {isStaff && <th className="py-3 px-4 font-medium text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {filtered.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setDetailSession(s)}
                    className="hover:bg-[#101A2E]/70 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#F8FAFC] flex items-center gap-1.5">
                        <span>{s.title}</span>
                        {s.requireLocation && (
                          <span
                            title={`Location check required (${s.allowedRadiusMeters}m radius)`}
                            className="inline-flex items-center gap-0.5 text-[10px] text-[#22D3EE]"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>{s.allowedRadiusMeters}m</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[#64748B]">{s.sessionType}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">
                      <div>{s.sessionDate}</div>
                      <div className="text-[#64748B]">
                        {s.startTime ? `${s.startTime}${s.endTime ? ` – ${s.endTime}` : ''}` : 'Flexible'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">
                      <div className="capitalize">{s.mode}</div>
                      <div className="text-[#64748B]">{s.batchName || 'Custom / All'}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {isStaff ? (
                        <span>
                          {s.presentCount + s.lateCount}/{s.assignedCount}
                        </span>
                      ) : (
                        <StatusText status={s.myAttendance?.status || 'unmarked'} />
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <StatusText status={s.status} />
                    </td>
                    {isStaff && (
                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => navigate(`/attendance?sessionId=${s.id}`)}
                            className="p-1.5 rounded-lg text-[#22D3EE] hover:bg-[#1E293B]"
                            title={
                              s.status === 'archived' || s.status === 'cancelled'
                                ? 'View preserved attendance history'
                                : 'Mark attendance'
                            }
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                          </button>
                          {s.status !== 'cancelled' && s.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={() => navigate(`/qr-attendance?sessionId=${s.id}`)}
                              className="p-1.5 rounded-lg text-[#3B82F6] hover:bg-[#1E293B]"
                              title="QR attendance"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {s.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={() => openEdit(s)}
                              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
                              title="Edit session"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDuplicate(s)}
                            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
                            title="Duplicate session"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {s.status === 'upcoming' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleMarkCompleted(s)}
                                className="p-1.5 rounded-lg text-[#10B981] hover:bg-[#1E293B]"
                                title="Mark completed"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setActionTarget({ session: s, action: 'cancel' })}
                                className="p-1.5 rounded-lg text-[#F59E0B] hover:bg-[#1E293B]"
                                title="Cancel session"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {me?.effectiveRole === 'admin' && s.status !== 'archived' && !s.archivedAt && (
                            <button
                              type="button"
                              onClick={() => setActionTarget({ session: s, action: 'archive' })}
                              className="p-1.5 rounded-lg text-[#A78BFA] hover:bg-[#1E293B]"
                              title="Archive session"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Session Detail Modal */}
      <Modal
        open={Boolean(detailSession)}
        onClose={() => setDetailSession(null)}
        title={detailSession?.title || 'Session Details'}
      >
        {detailSession && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[#64748B]">Type:</span>{' '}
                <span className="text-[#F8FAFC]">{detailSession.sessionType}</span>
              </div>
              <div>
                <span className="text-[#64748B]">Status:</span>{' '}
                <StatusText status={detailSession.status} />
              </div>
              <div>
                <span className="text-[#64748B]">Date:</span>{' '}
                <span className="font-mono text-[#F8FAFC]">{detailSession.sessionDate}</span>
              </div>
              <div>
                <span className="text-[#64748B]">Time:</span>{' '}
                <span className="font-mono text-[#F8FAFC]">
                  {detailSession.startTime || '—'} {detailSession.endTime ? `– ${detailSession.endTime}` : ''}
                </span>
              </div>
              <div>
                <span className="text-[#64748B]">Mode:</span>{' '}
                <span className="capitalize text-[#F8FAFC]">{detailSession.mode}</span>
              </div>
              <div>
                <span className="text-[#64748B]">Location / Link:</span>{' '}
                <span className="text-[#F8FAFC] break-all">{detailSession.locationOrLink || '—'}</span>
              </div>
              {detailSession.requireLocation && (
                <div className="col-span-2 text-[#22D3EE] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>
                    QR location verification active ({detailSession.allowedRadiusMeters}m radius around{' '}
                    {detailSession.locationLat}, {detailSession.locationLng})
                  </span>
                </div>
              )}
              {detailSession.archivedAt && (
                <div className="col-span-2 text-[#A78BFA]">
                  <span className="text-[#64748B]">Archived At:</span>{' '}
                  <span className="font-mono">
                    {new Date(detailSession.archivedAt).toLocaleString()}
                  </span>
                </div>
              )}
            </div>
            {detailSession.description && (
              <div className="p-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-[#CBD5E1]">
                {detailSession.description}
              </div>
            )}
            {isStaff && (
              <div className="flex justify-end gap-2 pt-2">
                {detailSession.status !== 'cancelled' && detailSession.status !== 'archived' && (
                  <SecondaryButton
                    onClick={() => {
                      const id = detailSession.id;
                      setDetailSession(null);
                      navigate(`/qr-attendance?sessionId=${id}`);
                    }}
                  >
                    Generate QR Code
                  </SecondaryButton>
                )}
                <PrimaryButton
                  onClick={() => {
                    const id = detailSession.id;
                    setDetailSession(null);
                    navigate(`/attendance?sessionId=${id}`);
                  }}
                >
                  {detailSession.status === 'archived' || detailSession.status === 'cancelled'
                    ? 'View Attendance History'
                    : 'Mark Attendance'}
                </PrimaryButton>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Cancel / Archive Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(actionTarget)}
        onClose={() => setActionTarget(null)}
        onConfirm={confirmSessionAction}
        loading={processingAction}
        title={
          actionTarget?.action === 'archive'
            ? 'Archive Session?'
            : 'Cancel Session?'
        }
        message={
          actionTarget?.action === 'archive'
            ? `Archive "${actionTarget?.session.title}"? This removes the session from active attendance and QR lists, while all existing attendance records, audit logs, and historical reports will be permanently preserved.`
            : `Cancel "${actionTarget?.session.title}"? This stops new attendance marking and QR check-ins and notifies assigned students, while all existing attendance records and audit history will be preserved.`
        }
        confirmLabel={
          actionTarget?.action === 'archive' ? 'Archive Session' : 'Cancel Session'
        }
      />

      {/* Create / Edit Session Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Session' : 'Create Custom Session'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={labelClass}>Session Name *</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Morning Yoga Session / AI/ML Training"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Session Type</label>
              <select
                value={form.sessionType}
                onChange={(e) => setForm({ ...form, sessionType: e.target.value })}
                className={inputClass}
              >
                {SESSION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                <option value="__custom__">Custom Type...</option>
              </select>
            </div>

            {form.sessionType === '__custom__' && (
              <div>
                <label className={labelClass}>Custom Session Type *</label>
                <input
                  type="text"
                  required
                  value={form.customType}
                  onChange={(e) => setForm({ ...form, customType: e.target.value })}
                  placeholder="e.g. Cloud Architecture Lab"
                  className={inputClass}
                />
              </div>
            )}

            <div>
              <label className={labelClass}>Session Date *</label>
              <input
                type="date"
                required
                value={form.sessionDate}
                onChange={(e) => setForm({ ...form, sessionDate: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Start Time</label>
              <input
                type="time"
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>End Time</label>
              <input
                type="time"
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Session Mode</label>
              <select
                value={form.mode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    mode: e.target.value as 'online' | 'offline',
                    requireLocation: e.target.value === 'online' ? false : form.requireLocation,
                  })
                }
                className={inputClass}
              >
                <option value="offline">Offline (In-Person)</option>
                <option value="online">Online (Virtual)</option>
              </select>
            </div>

            <div>
              <label className={labelClass}>
                {form.mode === 'online' ? 'Meeting Link' : 'Location / Room'}
              </label>
              <input
                type="text"
                value={form.locationOrLink}
                onChange={(e) => setForm({ ...form, locationOrLink: e.target.value })}
                placeholder={form.mode === 'online' ? 'https://meet.google.com/...' : 'Training Hall A'}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Batch (Optional)</label>
              <select
                value={form.batchId}
                onChange={(e) => setForm({ ...form, batchId: e.target.value })}
                className={inputClass}
              >
                <option value="">No specific batch</option>
                {batches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            {me?.effectiveRole === 'admin' && (
              <div>
                <label className={labelClass}>Assign Mentor (Optional)</label>
                <select
                  value={form.mentorId}
                  onChange={(e) => setForm({ ...form, mentorId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">Unassigned</option>
                  {mentors.map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      {m.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {form.mode === 'offline' && (
            <div className="p-4 rounded-xl bg-[#0B1120] border border-[#1E293B] space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs font-medium text-[#F8FAFC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.requireLocation}
                    onChange={(e) => setForm({ ...form, requireLocation: e.target.checked })}
                  />
                  <MapPin className="w-3.5 h-3.5 text-[#22D3EE]" />
                  <span>Require Optional Venue Location Check for QR Check-In</span>
                </label>
                {form.requireLocation && (
                  <SecondaryButton
                    onClick={captureCurrentCoordinates}
                    disabled={capturingGeo}
                    className="text-xs px-2.5 py-1"
                  >
                    {capturingGeo ? 'Locating...' : 'Use Current Location'}
                  </SecondaryButton>
                )}
              </div>

              {form.requireLocation && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelClass}>Latitude *</label>
                    <input
                      type="number"
                      step="any"
                      required={form.requireLocation}
                      value={form.locationLat}
                      onChange={(e) => setForm({ ...form, locationLat: e.target.value })}
                      placeholder="12.971598"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Longitude *</label>
                    <input
                      type="number"
                      step="any"
                      required={form.requireLocation}
                      value={form.locationLng}
                      onChange={(e) => setForm({ ...form, locationLng: e.target.value })}
                      placeholder="77.594566"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Allowed Radius (m)</label>
                    <input
                      type="number"
                      min={20}
                      max={5000}
                      value={form.allowedRadiusMeters}
                      onChange={(e) =>
                        setForm({ ...form, allowedRadiusMeters: Number(e.target.value) || 150 })
                      }
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <label className={labelClass}>Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={inputClass}
            />
          </div>

          <div className="space-y-2">
            <label className={labelClass}>Student Selection</label>
            <div className="flex flex-wrap gap-3 text-xs">
              {!editing && (
                <>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="selectionMode"
                      checked={form.selectionMode === 'all_active'}
                      onChange={() => setForm({ ...form, selectionMode: 'all_active' })}
                    />
                    <span>All Active Students</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="selectionMode"
                      checked={form.selectionMode === 'batch'}
                      onChange={() => setForm({ ...form, selectionMode: 'batch' })}
                    />
                    <span>Students in Selected Batch</span>
                  </label>
                </>
              )}
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="selectionMode"
                  checked={form.selectionMode === 'selected'}
                  onChange={() => setForm({ ...form, selectionMode: 'selected' })}
                />
                <span>Selected Students ({form.studentIds.length})</span>
              </label>
            </div>

            {form.selectionMode === 'selected' && (
              <div className="max-h-40 overflow-y-auto p-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {students.map((st) => (
                  <label key={st.id} className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.studentIds.includes(st.id)}
                      onChange={() => toggleStudent(st.id)}
                    />
                    <span className="truncate">
                      {st.fullName} ({st.studentCode})
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={form.isEligible}
              onChange={(e) => setForm({ ...form, isEligible: e.target.checked })}
            />
            <span>Count this session in attendance percentage calculations</span>
          </label>

          <div className="flex justify-end gap-3 pt-2">
            <SecondaryButton onClick={() => setModalOpen(false)}>Cancel</SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Session'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

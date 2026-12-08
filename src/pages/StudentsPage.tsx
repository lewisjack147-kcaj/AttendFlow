import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ExcelJS from 'exceljs';
import {
  Search,
  Plus,
  Users,
  Edit2,
  Power,
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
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

interface ParsedImportRow {
  fullName: string;
  email: string;
  studentCode?: string;
  phone?: string;
  collegeName?: string;
  course?: string;
  batchCode?: string;
  isActive?: string | boolean;
}

function parseCsvText(text: string): ParsedImportRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  return lines.slice(1).map((line) => {
    const cells = splitLine(line);
    const get = (...keys: string[]) => {
      const idx = headers.findIndex((h) => keys.includes(h));
      return idx >= 0 ? cells[idx] || '' : '';
    };
    return {
      fullName: get('fullname', 'name', 'studentname'),
      email: get('email', 'googleemail', 'emailaddress'),
      studentCode: get('studentid', 'studentcode', 'code', 'id'),
      phone: get('phone', 'phonenumber', 'mobile'),
      collegeName: get('college', 'collegename', 'institution'),
      course: get('course', 'stream', 'department'),
      batchCode: get('batch', 'batchcode', 'batchname'),
      isActive: get('status', 'isactive', 'active') || 'active',
    };
  });
}

export function StudentsPage() {
  const { me } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = me?.effectiveRole === 'admin';

  const [students, setStudents] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBatchId, setBulkBatchId] = useState('');
  const [bulkConfirm, setBulkConfirm] = useState<'activate' | 'deactivate' | null>(null);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  // Add/Edit student modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    studentCode: '',
    fullName: '',
    email: '',
    phone: '',
    collegeName: '',
    course: '',
    photoUrl: '',
    batchIds: [] as number[],
    isActive: true,
  });

  // Bulk import wizard modal
  const [importOpen, setImportOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importPreview, setImportPreview] = useState<{
    summary: { total: number; valid: number; invalid: number };
    rows: any[];
  } | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([]);
  const [validatingImport, setValidatingImport] = useState(false);
  const [committingImport, setCommittingImport] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [stRes, bRes] = await Promise.all([
        apiRequest('/api/students'),
        apiRequest('/api/batches'),
      ]);
      setStudents(stRes);
      setBatches(bRes);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load students');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (searchParams.get('import') === '1' && isAdmin) {
      setImportOpen(true);
    }
  }, [searchParams, isAdmin]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      studentCode: '',
      fullName: '',
      email: '',
      phone: '',
      collegeName: '',
      course: '',
      photoUrl: '',
      batchIds: [],
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (st: any) => {
    setEditing(st);
    setForm({
      studentCode: st.studentCode || '',
      fullName: st.fullName || '',
      email: st.email || '',
      phone: st.phone || '',
      collegeName: st.collegeName || '',
      course: st.course || '',
      photoUrl: st.photoUrl || '',
      batchIds: (st.batches || []).map((b: any) => b.id),
      isActive: st.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await apiRequest(`/api/students/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        pushToast({ variant: 'success', message: `Updated ${form.fullName}` });
      } else {
        await apiRequest('/api/students', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        pushToast({ variant: 'success', message: `Added student ${form.fullName}` });
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to save student');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (st: any, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await apiRequest(`/api/students/${st.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !st.isActive }),
      });
      pushToast({
        variant: 'success',
        message: `${st.fullName} is now ${!st.isActive ? 'active' : 'inactive'}`,
      });
      await loadData();
    } catch (err: any) {
      pushToast({ variant: 'error', message: err.message || 'Failed to update status' });
    }
  };

  const toggleBatchInForm = (id: number) => {
    setForm((prev) => ({
      ...prev,
      batchIds: prev.batchIds.includes(id)
        ? prev.batchIds.filter((x) => x !== id)
        : [...prev.batchIds, id],
    }));
  };

  const filtered = students.filter((st) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      st.fullName.toLowerCase().includes(q) ||
      st.studentCode.toLowerCase().includes(q) ||
      st.email.toLowerCase().includes(q);
    const matchesBatch =
      batchFilter === 'all' ||
      (st.batches || []).some((b: any) => String(b.id) === batchFilter);
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' ? st.isActive : !st.isActive);
    return matchesSearch && matchesBatch && matchesStatus;
  });

  const toggleSelect = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    const visibleIds = filtered.map((s) => s.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : visibleIds);
  };

  const executeBulkAction = async (action: 'activate' | 'deactivate' | 'assign_batch') => {
    if (selectedIds.length === 0) return;
    setBulkProcessing(true);
    try {
      const res = await apiRequest<{ updatedCount: number }>('/api/students/bulk', {
        method: 'POST',
        body: JSON.stringify({
          action,
          studentIds: selectedIds,
          batchId: action === 'assign_batch' ? Number(bulkBatchId) : undefined,
        }),
      });
      pushToast({
        variant: 'success',
        message: `Updated ${res.updatedCount} selected student(s).`,
      });
      setBulkConfirm(null);
      setSelectedIds([]);
      await loadData();
    } catch (err: any) {
      pushToast({ variant: 'error', message: err.message || 'Bulk action failed' });
    } finally {
      setBulkProcessing(false);
    }
  };

  const exportStudentsExcel = async () => {
    const target =
      selectedIds.length > 0
        ? filtered.filter((s) => selectedIds.includes(s.id))
        : filtered;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Students');
    ws.columns = [
      { header: 'Student ID', key: 'studentCode', width: 16 },
      { header: 'Full Name', key: 'fullName', width: 24 },
      { header: 'Email', key: 'email', width: 28 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'College', key: 'collegeName', width: 24 },
      { header: 'Course', key: 'course', width: 20 },
      { header: 'Batches', key: 'batches', width: 24 },
      { header: 'Attendance %', key: 'pct', width: 14 },
      { header: 'Status', key: 'status', width: 12 },
    ];
    target.forEach((s) =>
      ws.addRow({
        studentCode: s.studentCode,
        fullName: s.fullName,
        email: s.email,
        phone: s.phone || '',
        collegeName: s.collegeName || '',
        course: s.course || '',
        batches: (s.batches || []).map((b: any) => b.name).join(', '),
        pct: s.attendanceSummary?.attendancePercentage ?? '—',
        status: s.isActive ? 'Active' : 'Inactive',
      })
    );
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendflow-students-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadSampleTemplate = async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('ImportTemplate');
    ws.columns = [
      { header: 'Full Name', key: 'fullName', width: 24 },
      { header: 'Email', key: 'email', width: 28 },
      { header: 'Student ID', key: 'studentCode', width: 16 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'College', key: 'collegeName', width: 22 },
      { header: 'Course', key: 'course', width: 18 },
      { header: 'Batch Code', key: 'batchCode', width: 16 },
      { header: 'Status', key: 'isActive', width: 12 },
    ];
    ws.addRow({
      fullName: 'Aarav Sharma',
      email: 'aarav.sharma@example.com',
      studentCode: 'INT-2026-101',
      phone: '+91 9876543210',
      collegeName: 'National Institute of Technology',
      course: 'B.Tech CSE',
      batchCode: batches[0]?.code || '',
      isActive: 'Active',
    });
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'attendflow-student-import-template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    setValidatingImport(true);
    setImportPreview(null);

    try {
      let rows: ParsedImportRow[] = [];
      if (file.name.toLowerCase().endsWith('.csv')) {
        const text = await file.text();
        rows = parseCsvText(text);
      } else {
        const buf = await file.arrayBuffer();
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf);
        const ws = wb.worksheets[0];
        if (ws) {
          const headerMap: Record<number, string> = {};
          ws.getRow(1).eachCell((cell, colNumber) => {
            headerMap[colNumber] = String(cell.value || '')
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '');
          });
          ws.eachRow((row, rowNum) => {
            if (rowNum === 1) return;
            const obj: Record<string, string> = {};
            row.eachCell((cell, colNumber) => {
              const key = headerMap[colNumber];
              if (key) obj[key] = String(cell.text || cell.value || '').trim();
            });
            const pick = (...k: string[]) => k.map((x) => obj[x]).find(Boolean) || '';
            if (pick('fullname', 'name', 'studentname', 'email', 'googleemail')) {
              rows.push({
                fullName: pick('fullname', 'name', 'studentname'),
                email: pick('email', 'googleemail', 'emailaddress'),
                studentCode: pick('studentid', 'studentcode', 'code', 'id'),
                phone: pick('phone', 'phonenumber', 'mobile'),
                collegeName: pick('college', 'collegename', 'institution'),
                course: pick('course', 'stream', 'department'),
                batchCode: pick('batch', 'batchcode', 'batchname'),
                isActive: pick('status', 'isactive', 'active') || 'active',
              });
            }
          });
        }
      }

      if (rows.length === 0) {
        pushToast({ variant: 'error', message: 'No rows detected in uploaded file.' });
        return;
      }

      setParsedRows(rows);
      const previewRes = await apiRequest('/api/students/import', {
        method: 'POST',
        body: JSON.stringify({ rows, dryRun: true }),
      });
      setImportPreview(previewRes);
    } catch (err: any) {
      pushToast({ variant: 'error', message: err.message || 'Failed to parse import file' });
    } finally {
      setValidatingImport(false);
    }
  };

  const downloadErrorReport = () => {
    if (!importPreview) return;
    const bad = importPreview.rows.filter((r) => !r.valid);
    if (bad.length === 0) return;
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Row', 'Full Name', 'Email', 'Student ID', 'Batch Code', 'Errors'];
    const csvRows = bad.map((r) => [
      r.rowNumber,
      r.normalized.fullName,
      r.normalized.email,
      r.normalized.studentCode,
      r.normalized.batchRef || '',
      r.errors.join('; '),
    ]);
    const csv = [headers.map(escape).join(','), ...csvRows.map((r) => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'attendflow-import-errors.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const commitBulkImport = async (skipInvalid: boolean) => {
    if (parsedRows.length === 0) return;
    setCommittingImport(true);
    try {
      const res = await apiRequest<{ importedCount: number; skippedCount: number }>(
        '/api/students/import',
        {
          method: 'POST',
          body: JSON.stringify({ rows: parsedRows, dryRun: false, skipInvalid }),
        }
      );
      pushToast({
        variant: 'success',
        title: 'Bulk Import Complete',
        message: `Imported ${res.importedCount} student(s)${res.skippedCount > 0 ? ` (${res.skippedCount} invalid skipped)` : ''}.`,
      });
      setImportOpen(false);
      setImportPreview(null);
      setParsedRows([]);
      setSearchParams({}, { replace: true });
      await loadData();
    } catch (err: any) {
      pushToast({ variant: 'error', message: err.message || 'Import failed' });
    } finally {
      setCommittingImport(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">
            {isAdmin ? 'Student Directory & Bulk Operations' : 'My Assigned Students'}
          </h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Click any student for individual attendance history, or select rows for batch operations
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SecondaryButton onClick={exportStudentsExcel} disabled={filtered.length === 0}>
            <Download className="w-3.5 h-3.5" />
            <span>{selectedIds.length > 0 ? `Export (${selectedIds.length})` : 'Export Excel'}</span>
          </SecondaryButton>
          {isAdmin && (
            <>
              <SecondaryButton onClick={() => setImportOpen(true)}>
                <Upload className="w-3.5 h-3.5" />
                <span>Bulk Import Excel/CSV</span>
              </SecondaryButton>
              <PrimaryButton onClick={openCreate}>
                <Plus className="w-4 h-4" />
                <span>Add Student</span>
              </PrimaryButton>
            </>
          )}
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {/* Bulk Action Bar */}
      {isAdmin && selectedIds.length > 0 && (
        <Card className="p-3.5 border-[#3B82F6]/40 bg-[#101A2E] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="text-xs font-medium text-[#22D3EE]">
            {selectedIds.length} student{selectedIds.length > 1 ? 's' : ''} selected
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <SecondaryButton
              onClick={() => setBulkConfirm('activate')}
              className="text-xs px-3 py-1.5"
            >
              Activate Selected
            </SecondaryButton>
            <SecondaryButton
              onClick={() => setBulkConfirm('deactivate')}
              className="text-xs px-3 py-1.5"
            >
              Deactivate Selected
            </SecondaryButton>
            <div className="flex items-center gap-1.5">
              <select
                value={bulkBatchId}
                onChange={(e) => setBulkBatchId(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-[#0B1120] border border-[#1E293B] text-[#F8FAFC]"
              >
                <option value="">Assign to Batch...</option>
                {batches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </select>
              <PrimaryButton
                onClick={() => void executeBulkAction('assign_batch')}
                disabled={!bulkBatchId || bulkProcessing}
                className="text-xs px-3 py-1.5"
              >
                Apply
              </PrimaryButton>
            </div>
          </div>
        </Card>
      )}

      <Card className="p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by student name, ID, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          aria-label="Filter by batch"
          value={batchFilter}
          onChange={(e) => setBatchFilter(e.target.value)}
          className={`${inputClass} md:w-48`}
        >
          <option value="all">All Batches</option>
          {batches.map((b) => (
            <option key={b.id} value={String(b.id)}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`${inputClass} md:w-40`}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </Card>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No students found"
          description={
            students.length === 0
              ? 'Add or bulk import students to enroll them in batches and track session attendance.'
              : 'Try adjusting your search query or batch filter.'
          }
          action={
            isAdmin && students.length === 0 ? (
              <div className="flex items-center gap-2">
                <SecondaryButton onClick={() => setImportOpen(true)}>Bulk Import</SecondaryButton>
                <PrimaryButton onClick={openCreate}>Add First Student</PrimaryButton>
              </div>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                  {isAdmin && (
                    <th className="py-3 px-4 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all visible students"
                        checked={
                          filtered.length > 0 &&
                          filtered.every((s) => selectedIds.includes(s.id))
                        }
                        onChange={toggleSelectAll}
                      />
                    </th>
                  )}
                  <th className="py-3 px-4 font-medium">Student ID</th>
                  <th className="py-3 px-4 font-medium">Full Name</th>
                  <th className="py-3 px-4 font-medium">College &amp; Course</th>
                  <th className="py-3 px-4 font-medium">Batches</th>
                  <th className="py-3 px-4 font-medium text-right">Attendance</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                  {isAdmin && <th className="py-3 px-4 font-medium text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {filtered.map((st) => (
                  <tr
                    key={st.id}
                    onClick={() => navigate(`/students/${st.id}`)}
                    className="hover:bg-[#101A2E]/70 cursor-pointer transition-colors"
                  >
                    {isAdmin && (
                      <td className="py-3 px-4" onClick={(e) => toggleSelect(st.id, e)}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(st.id)}
                          onChange={() => {}}
                          aria-label={`Select ${st.fullName}`}
                        />
                      </td>
                    )}
                    <td className="py-3 px-4 font-mono text-[#22D3EE] whitespace-nowrap">
                      {st.studentCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#F8FAFC]">{st.fullName}</div>
                      <div className="text-[#64748B]">{st.email}</div>
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">
                      <div>{st.collegeName || '—'}</div>
                      <div className="text-[#64748B]">{st.course || ''}</div>
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">
                      {(st.batches || []).length > 0
                        ? st.batches.map((b: any) => b.name).join(' · ')
                        : 'Unassigned'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {st.attendanceSummary?.attendancePercentage !== null
                        ? `${st.attendanceSummary.attendancePercentage}%`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <StatusText status={st.isActive ? 'active' : 'inactive'} />
                    </td>
                    {isAdmin && (
                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(st)}
                            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
                            title="Edit student"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => toggleActive(st, e)}
                            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B]"
                            title={st.isActive ? 'Deactivate student' : 'Activate student'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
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

      {/* Bulk Activate / Deactivate Confirmation */}
      <ConfirmDialog
        open={Boolean(bulkConfirm)}
        onClose={() => setBulkConfirm(null)}
        onConfirm={() => bulkConfirm && void executeBulkAction(bulkConfirm)}
        danger={bulkConfirm === 'deactivate'}
        loading={bulkProcessing}
        title={
          bulkConfirm === 'activate'
            ? 'Activate Selected Students?'
            : 'Deactivate Selected Students?'
        }
        message={`This will ${bulkConfirm} ${selectedIds.length} selected student account(s) and update their portal access immediately.`}
        confirmLabel={bulkConfirm === 'activate' ? 'Activate' : 'Deactivate'}
      />

      {/* Bulk Import Excel/CSV Wizard Modal */}
      <Modal
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          setSearchParams({}, { replace: true });
        }}
        title="Bulk Student Import (Excel / CSV)"
        maxWidth="max-w-4xl"
      >
        <div className="space-y-5 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#0B1120] border border-[#1E293B]">
            <div className="space-y-1">
              <div className="font-semibold text-[#F8FAFC]">1. Download Sample Template or Prepare File</div>
              <p className="text-[#94A3B8]">
                Supported columns: Full Name*, Email*, Student ID, Phone, College, Course, Batch Code, Status.
              </p>
            </div>
            <SecondaryButton onClick={downloadSampleTemplate}>
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#10B981]" />
              <span>Sample Template (.xlsx)</span>
            </SecondaryButton>
          </div>

          <div className="p-4 rounded-xl bg-[#0B1120] border border-dashed border-[#334155] flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-[#F8FAFC]">2. Upload .xlsx or .csv Student Roster</div>
              <div className="text-[#94A3B8] mt-0.5">
                {importFileName ? `Loaded: ${importFileName}` : 'File is validated before saving any rows.'}
              </div>
            </div>
            <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white font-medium">
              <Upload className="w-3.5 h-3.5" />
              <span>{validatingImport ? 'Validating...' : 'Choose File'}</span>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={handleImportFile}
                className="hidden"
              />
            </label>
          </div>

          {importPreview && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4 font-mono">
                  <span className="text-[#F8FAFC]">Total: {importPreview.summary.total}</span>
                  <span className="text-[#10B981]">Valid: {importPreview.summary.valid}</span>
                  <span className="text-[#EF4444]">Invalid: {importPreview.summary.invalid}</span>
                </div>
                {importPreview.summary.invalid > 0 && (
                  <SecondaryButton onClick={downloadErrorReport} className="text-xs px-3 py-1.5">
                    <Download className="w-3.5 h-3.5 text-[#EF4444]" />
                    <span>Download Error Report (.csv)</span>
                  </SecondaryButton>
                )}
              </div>

              <div className="max-h-72 overflow-auto rounded-lg border border-[#1E293B]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                      <th className="py-2 px-3">Row</th>
                      <th className="py-2 px-3">Student ID</th>
                      <th className="py-2 px-3">Name</th>
                      <th className="py-2 px-3">Email</th>
                      <th className="py-2 px-3">Batch</th>
                      <th className="py-2 px-3">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {importPreview.rows.map((r) => (
                      <tr
                        key={r.rowNumber}
                        className={r.valid ? '' : 'bg-[#EF4444]/10'}
                      >
                        <td className="py-2 px-3 font-mono">{r.rowNumber}</td>
                        <td className="py-2 px-3 font-mono text-[#22D3EE]">{r.normalized.studentCode}</td>
                        <td className="py-2 px-3 font-medium">{r.normalized.fullName || '—'}</td>
                        <td className="py-2 px-3">{r.normalized.email || '—'}</td>
                        <td className="py-2 px-3">{r.normalized.matchedBatchName || r.normalized.batchRef || '—'}</td>
                        <td className="py-2 px-3">
                          {r.valid ? (
                            <span className="inline-flex items-center gap-1 text-[#10B981]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                            </span>
                          ) : (
                            <span className="inline-flex items-start gap-1 text-[#FCA5A5]">
                              <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{r.errors.join('; ')}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <SecondaryButton onClick={() => setImportOpen(false)}>Close</SecondaryButton>
                {importPreview.summary.valid > 0 && (
                  <PrimaryButton
                    onClick={() => void commitBulkImport(importPreview.summary.invalid > 0)}
                    disabled={committingImport}
                  >
                    {committingImport
                      ? 'Importing...'
                      : importPreview.summary.invalid > 0
                      ? `Import ${importPreview.summary.valid} Valid Rows`
                      : `Confirm & Import All (${importPreview.summary.valid})`}
                  </PrimaryButton>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Single Student Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Student Details' : 'Add New Student'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Student ID (auto if blank)</label>
              <input
                type="text"
                value={form.studentCode}
                onChange={(e) => setForm({ ...form, studentCode: e.target.value })}
                placeholder="INT-2026-001"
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
              <label className={labelClass}>Phone Number</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>College Name</label>
              <input
                type="text"
                value={form.collegeName}
                onChange={(e) => setForm({ ...form, collegeName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Course / Stream</label>
              <input
                type="text"
                value={form.course}
                onChange={(e) => setForm({ ...form, course: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Assign Batches</label>
            {batches.length === 0 ? (
              <p className="text-xs text-[#64748B]">No batches created yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 rounded-lg bg-[#0B1120] border border-[#1E293B]">
                {batches.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.batchIds.includes(b.id)}
                      onChange={() => toggleBatchInForm(b.id)}
                      className="rounded border-[#334155]"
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
            <span>Account Active</span>
          </label>

          <div className="flex justify-end gap-3 pt-2">
            <SecondaryButton onClick={() => setModalOpen(false)}>Cancel</SecondaryButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Student'}
            </PrimaryButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

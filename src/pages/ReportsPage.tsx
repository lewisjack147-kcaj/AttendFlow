import { useEffect, useState } from 'react';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Download, FileSpreadsheet, FileText, FileBarChart2, Sparkles } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatCard,
  StatusText,
  SecondaryButton,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
  inputClass,
  labelClass,
} from '../components/ui';

type ReportTab =
  | 'overview'
  | 'rankings'
  | 'students'
  | 'sessions'
  | 'batches'
  | 'late'
  | 'leaves'
  | 'low';

type DatePreset = '' | 'today' | 'last_7' | 'last_30' | 'this_month' | 'prev_month';

export function ReportsPage() {
  const [tab, setTab] = useState<ReportTab>('overview');
  const [preset, setPreset] = useState<DatePreset>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [studentId, setStudentId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [status, setStatus] = useState('all');

  const [students, setStudents] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest('/api/students'),
      apiRequest('/api/batches'),
      apiRequest('/api/sessions?includeArchived=true'),
    ])
      .then(([st, b, s]) => {
        setStudents(st);
        setBatches(b);
        setSessions(s);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (preset) {
      params.set('preset', preset);
    } else {
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
    }
    if (studentId) params.set('studentId', studentId);
    if (batchId) params.set('batchId', batchId);
    if (sessionId) params.set('sessionId', sessionId);
    if (status && status !== 'all') params.set('status', status);

    apiRequest(`/api/reports/analytics?${params.toString()}`)
      .then((res) => {
        setReport(res);
        setError(null);
      })
      .catch((err) => setError(err.message || 'Failed to load analytics'))
      .finally(() => setLoading(false));
  }, [preset, dateFrom, dateTo, studentId, batchId, sessionId, status]);

  const applyPreset = (p: DatePreset) => {
    setPreset(p);
    if (p) {
      setDateFrom('');
      setDateTo('');
    }
  };

  const exportExcel = async () => {
    if (!report) return;
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'AttendFlow';

      const sSheet = wb.addWorksheet('Student-wise');
      sSheet.columns = [
        { header: 'Student ID', key: 'studentCode', width: 16 },
        { header: 'Full Name', key: 'fullName', width: 24 },
        { header: 'Email', key: 'email', width: 28 },
        { header: 'Batches', key: 'batches', width: 24 },
        { header: 'Present', key: 'presentCount', width: 10 },
        { header: 'Late', key: 'lateCount', width: 10 },
        { header: 'Absent', key: 'absentCount', width: 10 },
        { header: 'Excused', key: 'excusedCount', width: 10 },
        { header: 'Leave', key: 'leaveCount', width: 10 },
        { header: 'Attendance %', key: 'attendancePercentage', width: 14 },
      ];
      report.studentWise.forEach((r: any) =>
        sSheet.addRow({
          ...r,
          attendancePercentage: r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—',
        })
      );

      const sessSheet = wb.addWorksheet('Session-wise');
      sessSheet.columns = [
        { header: 'Date', key: 'sessionDate', width: 14 },
        { header: 'Session', key: 'title', width: 28 },
        { header: 'Type', key: 'sessionType', width: 22 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Batch', key: 'batchName', width: 20 },
        { header: 'Assigned', key: 'assigned', width: 10 },
        { header: 'Present', key: 'present', width: 10 },
        { header: 'Late', key: 'late', width: 10 },
        { header: 'Absent', key: 'absent', width: 10 },
        { header: 'Attendance %', key: 'attendancePercentage', width: 14 },
      ];
      report.sessionWise.forEach((r: any) =>
        sessSheet.addRow({
          ...r,
          attendancePercentage: r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—',
        })
      );

      const batchSheet = wb.addWorksheet('Batch-wise');
      batchSheet.columns = [
        { header: 'Code', key: 'code', width: 16 },
        { header: 'Batch Name', key: 'name', width: 24 },
        { header: 'Sessions', key: 'sessionCount', width: 10 },
        { header: 'Present', key: 'present', width: 10 },
        { header: 'Late', key: 'late', width: 10 },
        { header: 'Absent', key: 'absent', width: 10 },
        { header: 'Attendance %', key: 'attendancePercentage', width: 14 },
      ];
      report.batchWise.forEach((r: any) =>
        batchSheet.addRow({
          ...r,
          attendancePercentage: r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—',
        })
      );

      const lateSheet = wb.addWorksheet('Late Arrivals');
      lateSheet.columns = [
        { header: 'Date', key: 'sessionDate', width: 14 },
        { header: 'Session', key: 'sessionTitle', width: 24 },
        { header: 'Student ID', key: 'studentCode', width: 16 },
        { header: 'Student Name', key: 'studentName', width: 22 },
        { header: 'Scheduled Start', key: 'scheduledStart', width: 14 },
        { header: 'Late Minutes', key: 'lateMinutes', width: 14 },
      ];
      report.lateArrivals.forEach((r: any) => lateSheet.addRow(r));

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendflow-report-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const exportCsv = () => {
    if (!report) return;
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];

    if (tab === 'sessions') {
      headers = ['Date', 'Session', 'Type', 'Status', 'Batch', 'Assigned', 'Present', 'Late', 'Absent', 'Attendance %'];
      rows = report.sessionWise.map((r: any) => [
        r.sessionDate,
        r.title,
        r.sessionType,
        r.status,
        r.batchName,
        r.assigned,
        r.present,
        r.late,
        r.absent,
        r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—',
      ]);
    } else if (tab === 'batches') {
      headers = ['Code', 'Batch', 'Sessions', 'Present', 'Late', 'Absent', 'Attendance %'];
      rows = report.batchWise.map((r: any) => [
        r.code,
        r.name,
        r.sessionCount,
        r.present,
        r.late,
        r.absent,
        r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—',
      ]);
    } else if (tab === 'late') {
      headers = ['Date', 'Session', 'Student ID', 'Student Name', 'Scheduled Start', 'Late Minutes'];
      rows = report.lateArrivals.map((r: any) => [
        r.sessionDate,
        r.sessionTitle,
        r.studentCode,
        r.studentName,
        r.scheduledStart,
        r.lateMinutes,
      ]);
    } else if (tab === 'leaves') {
      headers = ['Student ID', 'Student Name', 'Start Date', 'End Date', 'Reason', 'Status'];
      rows = report.leaveReport.map((r: any) => [
        r.studentCode,
        r.studentName,
        r.startDate,
        r.endDate,
        r.reason,
        r.status,
      ]);
    } else {
      const source = tab === 'low' ? report.lowAttendance : report.studentWise;
      headers = ['Student ID', 'Full Name', 'Email', 'Batches', 'Present', 'Late', 'Absent', 'Excused', 'Leave', 'Attendance %'];
      rows = source.map((r: any) => [
        r.studentCode,
        r.fullName,
        r.email,
        r.batches,
        r.presentCount,
        r.lateCount,
        r.absentCount,
        r.excusedCount,
        r.leaveCount,
        r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—',
      ]);
    }

    const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendflow-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    if (!report) return;
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('AttendFlow — Attendance Analytics Report', 14, 18);
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(
      `Generated: ${new Date().toLocaleString()} | Policy Threshold: ${report.policy.lowAttendanceThreshold}%`,
      14,
      25
    );

    autoTable(doc, {
      startY: 32,
      head: [['Student ID', 'Name', 'Batches', 'Present', 'Late', 'Absent', 'Attendance %']],
      body: report.studentWise.map((r: any) => [
        r.studentCode,
        r.fullName,
        r.batches,
        r.presentCount,
        r.lateCount,
        r.absentCount,
        r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—',
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [59, 130, 246] },
    });

    doc.save(`attendflow-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const pieData = report
    ? [
        { name: 'Present', value: report.totals.present, color: '#10B981' },
        { name: 'Late', value: report.totals.late, color: '#F59E0B' },
        { name: 'Absent', value: report.totals.absent, color: '#EF4444' },
        { name: 'Excused/Leave', value: report.totals.excused + report.totals.leave, color: '#22D3EE' },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Smart Analytics &amp; Reports</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Real-time database reporting with smart insights, heatmaps, and Excel/CSV/PDF exports
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SecondaryButton onClick={exportCsv} disabled={!report}>
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </SecondaryButton>
          <SecondaryButton onClick={exportExcel} disabled={!report || exporting}>
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#10B981]" />
            <span>{exporting ? 'Exporting...' : 'Excel (.xlsx)'}</span>
          </SecondaryButton>
          <SecondaryButton onClick={exportPdf} disabled={!report}>
            <FileText className="w-3.5 h-3.5 text-[#EF4444]" />
            <span>PDF</span>
          </SecondaryButton>
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {/* Date Presets + Filter Bar */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs text-[#94A3B8] mr-1">Quick Range:</span>
          {(
            [
              ['', 'All Dates'],
              ['today', 'Today'],
              ['last_7', 'Last 7 Days'],
              ['last_30', 'Last 30 Days'],
              ['this_month', 'This Month'],
              ['prev_month', 'Previous Month'],
            ] as Array<[DatePreset, string]>
          ).map(([key, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => applyPreset(key)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                preset === key
                  ? 'bg-[#3B82F6] text-white'
                  : 'bg-[#101A2E] text-[#94A3B8] hover:text-white border border-[#1E293B]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className={labelClass}>From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setPreset('');
                setDateFrom(e.target.value);
              }}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setPreset('');
                setDateTo(e.target.value);
              }}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Batch</label>
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={inputClass}>
              <option value="">All Batches</option>
              {batches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Student</label>
            <select value={studentId} onChange={(e) => setStudentId(e.target.value)} className={inputClass}>
              <option value="">All Students</option>
              {students.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Session</label>
            <select value={sessionId} onChange={(e) => setSessionId(e.target.value)} className={inputClass}>
              <option value="">All Sessions</option>
              {sessions.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.sessionDate} · {s.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
              <option value="all">All Statuses</option>
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="absent">Absent</option>
              <option value="excused">Excused</option>
              <option value="leave">Leave</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Report Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#101A2E] border border-[#1E293B] rounded-lg overflow-x-auto">
        {(
          [
            ['overview', 'Charts & Heatmap'],
            ['rankings', 'Top & Lowest Students'],
            ['students', 'Student-wise'],
            ['sessions', 'Session-wise'],
            ['batches', 'Batch-wise'],
            ['late', 'Late Analysis'],
            ['leaves', 'Leave Report'],
            ['low', 'Low Attendance'],
          ] as Array<[ReportTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
              tab === key ? 'bg-[#3B82F6] text-white' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : !report ? null : tab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Present Records" value={report.totals.present} accent="emerald" />
            <StatCard label="Late Arrivals" value={report.totals.late} accent="amber" />
            <StatCard label="Absent Records" value={report.totals.absent} accent="crimson" />
            <StatCard label="Excused & Leave" value={report.totals.excused + report.totals.leave} accent="cyan" />
          </div>

          {/* Smart Insights */}
          {report.smartInsights?.length > 0 && (
            <Card className="p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#22D3EE]" />
                <h3 className="text-sm font-semibold">Smart Attendance Insights</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {report.smartInsights.map((ins: any) => (
                  <div
                    key={ins.id}
                    className="p-3.5 rounded-lg bg-[#101A2E] border border-[#1E293B] space-y-1"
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
          )}

          {/* Daily Trend + Distribution Donut */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2 p-5 space-y-3">
              <h3 className="text-sm font-semibold">Daily Attendance Trend</h3>
              {report.dailyTrend.length === 0 ? (
                <EmptyState
                  icon={FileBarChart2}
                  title="No trend data"
                  description="Adjust your filters or record attendance to visualize trends."
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.dailyTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                      <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                      <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#101A2E',
                          border: '1px solid #1E293B',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="present" name="Present" fill="#10B981" />
                      <Bar dataKey="late" name="Late" fill="#F59E0B" />
                      <Bar dataKey="absent" name="Absent" fill="#EF4444" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold">Present vs Absent vs Late</h3>
              {pieData.length === 0 ? (
                <EmptyState
                  icon={FileBarChart2}
                  title="No records"
                  description="No attendance records match the current filters."
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={88}
                        paddingAngle={2}
                      >
                        {pieData.map((entry, idx) => (
                          <Cell key={idx} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#101A2E',
                          border: '1px solid #1E293B',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          {/* Weekly Comparison + Batch Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold">Weekly Comparison</h3>
              {report.weeklyTrend.length === 0 ? (
                <EmptyState
                  icon={FileBarChart2}
                  title="No weekly data"
                  description="Weekly comparison appears once sessions span multiple dates."
                />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.weeklyTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                      <XAxis dataKey="week" stroke="#64748B" fontSize={11} />
                      <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#101A2E',
                          border: '1px solid #1E293B',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="present" name="Present" fill="#10B981" />
                      <Bar dataKey="late" name="Late" fill="#F59E0B" />
                      <Bar dataKey="absent" name="Absent" fill="#EF4444" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold">Batch-Wise Attendance Rate (%)</h3>
              {report.batchWise.length === 0 ? (
                <EmptyState
                  icon={FileBarChart2}
                  title="No batch data"
                  description="Assign sessions to batches to compare batch attendance."
                />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.batchWise}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                      <XAxis dataKey="code" stroke="#64748B" fontSize={11} />
                      <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#101A2E',
                          border: '1px solid #1E293B',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="attendancePercentage" name="Attendance %" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          {/* Monthly Trend + Heatmap */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold">Monthly Attendance Rate (%)</h3>
              {report.monthlyTrend.length === 0 ? (
                <EmptyState
                  icon={FileBarChart2}
                  title="No monthly data"
                  description="Monthly attendance trends appear when sessions are marked."
                />
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={report.monthlyTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                      <XAxis dataKey="month" stroke="#64748B" fontSize={11} />
                      <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#101A2E',
                          border: '1px solid #1E293B',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Line type="monotone" dataKey="percentage" name="Attendance %" stroke="#22D3EE" strokeWidth={2.5} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Attendance Density Heatmap</h3>
                <span className="text-[11px] text-[#94A3B8]">Recent active dates</span>
              </div>
              {!report.heatmap || report.heatmap.length === 0 ? (
                <EmptyState
                  icon={FileBarChart2}
                  title="No heatmap dates"
                  description="Daily attendance intensity blocks render as sessions occur."
                />
              ) : (
                <div className="grid grid-cols-7 gap-2">
                  {report.heatmap.slice(-28).map((d: any) => {
                    const pct = d.percentage;
                    const color =
                      pct === null
                        ? 'bg-[#101A2E] border-[#1E293B] text-[#64748B]'
                        : pct >= 90
                        ? 'bg-[#10B981]/85 border-[#10B981] text-white'
                        : pct >= 75
                        ? 'bg-[#3B82F6]/75 border-[#3B82F6] text-white'
                        : pct >= 60
                        ? 'bg-[#F59E0B]/80 border-[#F59E0B] text-white'
                        : 'bg-[#EF4444]/80 border-[#EF4444] text-white';
                    return (
                      <div
                        key={d.date}
                        title={`${d.date}: ${d.attended}/${d.total} attended (${pct ?? '—'}%)`}
                        className={`p-2 rounded-lg border text-center ${color}`}
                      >
                        <div className="text-[10px] font-mono tabular-nums">{d.date.slice(5)}</div>
                        <div className="text-xs font-semibold font-mono tabular-nums">
                          {pct !== null ? `${Math.round(pct)}%` : '—'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : tab === 'rankings' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#10B981]">Top Attendance Students</h3>
            {(report.topStudents || []).length === 0 ? (
              <EmptyState icon={FileBarChart2} title="No rated students" description="Record sessions to rank students." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1E293B] text-[#64748B]">
                      <th className="py-2 font-medium">Student</th>
                      <th className="py-2 font-medium text-right">Attended</th>
                      <th className="py-2 font-medium text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {report.topStudents.map((s: any) => (
                      <tr key={s.studentId}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#F8FAFC]">{s.fullName}</div>
                          <div className="text-[#64748B] font-mono">{s.studentCode}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {s.attendedCount}/{s.eligibleDenominator}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-[#10B981]">
                          {s.attendancePercentage}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#EF4444]">Lowest Attendance Students</h3>
            {(report.lowestStudents || []).length === 0 ? (
              <EmptyState icon={FileBarChart2} title="No rated students" description="Record sessions to rank students." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1E293B] text-[#64748B]">
                      <th className="py-2 font-medium">Student</th>
                      <th className="py-2 font-medium text-right">Attended</th>
                      <th className="py-2 font-medium text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {report.lowestStudents.map((s: any) => (
                      <tr key={s.studentId}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#F8FAFC]">{s.fullName}</div>
                          <div className="text-[#64748B] font-mono">{s.studentCode}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {s.attendedCount}/{s.eligibleDenominator}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-[#EF4444]">
                          {s.attendancePercentage}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : tab === 'students' || tab === 'low' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                  <th className="py-3 px-4 font-medium">Student ID</th>
                  <th className="py-3 px-4 font-medium">Full Name</th>
                  <th className="py-3 px-4 font-medium">Batches</th>
                  <th className="py-3 px-4 font-medium text-right">Present</th>
                  <th className="py-3 px-4 font-medium text-right">Late</th>
                  <th className="py-3 px-4 font-medium text-right">Absent</th>
                  <th className="py-3 px-4 font-medium text-right">Excused / Leave</th>
                  <th className="py-3 px-4 font-medium text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {(tab === 'low' ? report.lowAttendance : report.studentWise).map((r: any) => (
                  <tr key={r.studentId} className="hover:bg-[#101A2E]/70">
                    <td className="py-3 px-4 font-mono text-[#22D3EE]">{r.studentCode}</td>
                    <td className="py-3 px-4 font-medium">{r.fullName}</td>
                    <td className="py-3 px-4 text-[#94A3B8]">{r.batches}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#10B981]">{r.presentCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#F59E0B]">{r.lateCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#EF4444]">{r.absentCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#22D3EE]">
                      {r.excusedCount + r.leaveCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : tab === 'sessions' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Session</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Batch</th>
                  <th className="py-3 px-4 font-medium text-right">Assigned</th>
                  <th className="py-3 px-4 font-medium text-right">Present</th>
                  <th className="py-3 px-4 font-medium text-right">Late</th>
                  <th className="py-3 px-4 font-medium text-right">Absent</th>
                  <th className="py-3 px-4 font-medium text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {report.sessionWise.map((r: any) => (
                  <tr key={r.sessionId} className="hover:bg-[#101A2E]/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">{r.sessionDate}</td>
                    <td className="py-3 px-4 font-medium">{r.title}</td>
                    <td className="py-3 px-4">
                      <StatusText status={r.status} />
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">{r.batchName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.assigned}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#10B981]">{r.present}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#F59E0B]">{r.late}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#EF4444]">{r.absent}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : tab === 'batches' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                  <th className="py-3 px-4 font-medium">Code</th>
                  <th className="py-3 px-4 font-medium">Batch Name</th>
                  <th className="py-3 px-4 font-medium text-right">Sessions</th>
                  <th className="py-3 px-4 font-medium text-right">Present</th>
                  <th className="py-3 px-4 font-medium text-right">Late</th>
                  <th className="py-3 px-4 font-medium text-right">Absent</th>
                  <th className="py-3 px-4 font-medium text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {report.batchWise.map((r: any) => (
                  <tr key={r.batchId} className="hover:bg-[#101A2E]/70">
                    <td className="py-3 px-4 font-mono text-[#22D3EE]">{r.code}</td>
                    <td className="py-3 px-4 font-medium">{r.name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.sessionCount}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#10B981]">{r.present}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#F59E0B]">{r.late}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#EF4444]">{r.absent}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {r.attendancePercentage !== null ? `${r.attendancePercentage}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : tab === 'late' ? (
        <div className="space-y-6">
          {(report.lateAnalysis || []).length > 0 && (
            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold">Late Arrival Frequency Analysis</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1E293B] text-[#64748B]">
                      <th className="py-2 font-medium">Student</th>
                      <th className="py-2 font-medium text-right">Late Check-Ins</th>
                      <th className="py-2 font-medium text-right">Total Late Minutes</th>
                      <th className="py-2 font-medium text-right">Average Delay</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {report.lateAnalysis.map((row: any) => (
                      <tr key={row.studentId}>
                        <td className="py-2.5 pr-3 font-medium">
                          {row.fullName} · <span className="font-mono text-[#64748B]">{row.studentCode}</span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#F59E0B]">{row.lateCount}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{row.totalMinutes} min</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">{row.avgLateMinutes} min</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                    <th className="py-3 px-4 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium">Session</th>
                    <th className="py-3 px-4 font-medium">Student</th>
                    <th className="py-3 px-4 font-medium">Scheduled Start</th>
                    <th className="py-3 px-4 font-medium">Actual Check-in</th>
                    <th className="py-3 px-4 font-medium text-right">Late Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]/60">
                  {report.lateArrivals.map((r: any) => (
                    <tr key={r.id} className="hover:bg-[#101A2E]/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#94A3B8]">{r.sessionDate}</td>
                      <td className="py-3 px-4 font-medium">{r.sessionTitle}</td>
                      <td className="py-3 px-4">
                        {r.studentName} · <span className="font-mono text-[#64748B]">{r.studentCode}</span>
                      </td>
                      <td className="py-3 px-4 font-mono">{r.scheduledStart}</td>
                      <td className="py-3 px-4 font-mono text-[#94A3B8]">
                        {r.checkInTime ? new Date(r.checkInTime).toLocaleTimeString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#F59E0B]">
                        {r.lateMinutes} min
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#101A2E] text-[#64748B]">
                  <th className="py-3 px-4 font-medium">Student</th>
                  <th className="py-3 px-4 font-medium">Dates</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {report.leaveReport.map((r: any) => (
                  <tr key={r.id} className="hover:bg-[#101A2E]/70">
                    <td className="py-3 px-4">
                      {r.studentName} · <span className="font-mono text-[#64748B]">{r.studentCode}</span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      {r.startDate} → {r.endDate}
                    </td>
                    <td className="py-3 px-4 text-[#CBD5E1]">{r.reason}</td>
                    <td className="py-3 px-4 text-right">
                      <StatusText status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

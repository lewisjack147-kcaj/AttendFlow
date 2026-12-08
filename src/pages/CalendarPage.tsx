import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarRange } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import {
  Card,
  StatusText,
  SecondaryButton,
  LoadingSkeleton,
  AlertBanner,
  EmptyState,
  inputClass,
} from '../components/ui';

type ViewMode = 'month' | 'week' | 'day';

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getStatusColorClasses(status: string): string {
  switch (status) {
    case 'present':
      return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300';
    case 'absent':
      return 'bg-rose-500/15 border-rose-500/40 text-rose-300';
    case 'late':
      return 'bg-amber-500/15 border-amber-500/40 text-amber-300';
    case 'excused':
      return 'bg-blue-500/15 border-blue-500/40 text-blue-300';
    case 'archived':
      return 'bg-violet-500/15 border-violet-500/40 text-violet-300';
    default:
      return 'bg-[#1E293B]/60 border-[#334155] text-[#94A3B8]';
  }
}

export function CalendarPage() {
  const { me } = useAuth();
  const isStaff = me?.effectiveRole === 'admin' || me?.effectiveRole === 'mentor';

  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [selectedDay, setSelectedDay] = useState<string>(() => toIsoDate(new Date()));

  const [events, setEvents] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);

  const [studentFilter, setStudentFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [sessionFilter, setSessionFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isStaff) {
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
    }
  }, [isStaff]);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (studentFilter) params.set('studentId', studentFilter);
    if (batchFilter) params.set('batchId', batchFilter);
    if (sessionFilter) params.set('sessionId', sessionFilter);

    apiRequest(`/api/attendance/calendar?${params.toString()}`)
      .then((res) => {
        setEvents(res);
        setError(null);
      })
      .catch((err) => setError(err.message || 'Failed to load calendar'))
      .finally(() => setLoading(false));
  }, [studentFilter, batchFilter, sessionFilter]);

  const eventsByDate = new Map<string, any[]>();
  for (const ev of events) {
    const list = eventsByDate.get(ev.sessionDate) || [];
    list.push(ev);
    eventsByDate.set(ev.sessionDate, list);
  }

  const navigatePeriod = (dir: -1 | 1) => {
    const next = new Date(cursorDate);
    if (viewMode === 'month') next.setMonth(next.getMonth() + dir);
    else if (viewMode === 'week') next.setDate(next.getDate() + dir * 7);
    else {
      next.setDate(next.getDate() + dir);
      setSelectedDay(toIsoDate(next));
    }
    setCursorDate(next);
  };

  // Build month grid
  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const startDayOfWeek = firstOfMonth.getDay();
  const gridStart = new Date(year, month, 1 - startDayOfWeek);
  const monthCells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    return d;
  });

  // Build week grid
  const weekStart = new Date(cursorDate);
  weekStart.setDate(cursorDate.getDate() - cursorDate.getDay());
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  const dayEvents = eventsByDate.get(selectedDay) || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Attendance Calendar</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#94A3B8] mt-1">
            <span className="text-emerald-400">Green: Present</span>
            <span>·</span>
            <span className="text-rose-400">Red: Absent</span>
            <span>·</span>
            <span className="text-amber-400">Orange: Late</span>
            <span>·</span>
            <span className="text-blue-400">Blue: Excused / Leave</span>
            <span>·</span>
            <span className="text-[#64748B]">Grey: No Session / Unmarked</span>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#111827] border border-[#1E293B] rounded-lg w-fit">
          {(['day', 'week', 'month'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                viewMode === m ? 'bg-[#2563EB] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {/* Controls & Filters */}
      <Card className="p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SecondaryButton onClick={() => navigatePeriod(-1)} className="px-2.5 py-1.5">
            <ChevronLeft className="w-4 h-4" />
          </SecondaryButton>
          <span className="text-sm font-semibold min-w-[160px] text-center">
            {viewMode === 'month'
              ? cursorDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
              : viewMode === 'week'
              ? `Week of ${toIsoDate(weekStart)}`
              : selectedDay}
          </span>
          <SecondaryButton onClick={() => navigatePeriod(1)} className="px-2.5 py-1.5">
            <ChevronRight className="w-4 h-4" />
          </SecondaryButton>
          <SecondaryButton
            onClick={() => {
              const now = new Date();
              setCursorDate(now);
              setSelectedDay(toIsoDate(now));
            }}
            className="text-xs px-3 py-1.5"
          >
            Today
          </SecondaryButton>
        </div>

        {isStaff && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1 max-w-2xl">
            <select
              aria-label="Filter by student"
              value={studentFilter}
              onChange={(e) => setStudentFilter(e.target.value)}
              className={inputClass}
            >
              <option value="">All Students</option>
              {students.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.fullName} ({s.studentCode})
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by batch"
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className={inputClass}
            >
              <option value="">All Batches</option>
              {batches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by session"
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              className={inputClass}
            >
              <option value="">All Sessions</option>
              {sessions.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.sessionDate} · {s.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </Card>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : viewMode === 'month' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <Card className="xl:col-span-8 p-4">
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-[#64748B] pb-2">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1 font-medium">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {monthCells.map((cell) => {
                const iso = toIsoDate(cell);
                const isCurrentMonth = cell.getMonth() === month;
                const isSelected = iso === selectedDay;
                const dayEvs = eventsByDate.get(iso) || [];
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setSelectedDay(iso)}
                    className={`min-h-[82px] p-1.5 rounded-lg border text-left flex flex-col justify-between transition-colors ${
                      isSelected
                        ? 'border-[#3B82F6] bg-[#2563EB]/10'
                        : 'border-[#1E293B] bg-[#0B1120]/60 hover:border-[#334155]'
                    } ${!isCurrentMonth ? 'opacity-40' : ''}`}
                  >
                    <span className="text-[11px] font-mono tabular-nums text-[#CBD5E1]">
                      {cell.getDate()}
                    </span>
                    <div className="space-y-1 w-full overflow-hidden">
                      {dayEvs.slice(0, 2).map((ev) => (
                        <div
                          key={ev.id}
                          className={`text-[10px] px-1.5 py-0.5 rounded border truncate ${getStatusColorClasses(
                            ev.displayStatus
                          )}`}
                        >
                          {ev.title}
                        </div>
                      ))}
                      {dayEvs.length > 2 && (
                        <div className="text-[10px] text-[#64748B] font-mono">
                          +{dayEvs.length - 2} more
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="xl:col-span-4 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold font-mono">{selectedDay}</h3>
              <p className="text-xs text-[#64748B]">Sessions &amp; attendance breakdown</p>
            </div>
            {dayEvents.length === 0 ? (
              <EmptyState
                icon={CalendarRange}
                title="No sessions scheduled"
                description="No training sessions were found for this date."
              />
            ) : (
              <div className="space-y-3">
                {dayEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className={`p-3 rounded-lg border text-xs space-y-1.5 ${getStatusColorClasses(
                      ev.displayStatus
                    )}`}
                  >
                    <div className="font-semibold">{ev.title}</div>
                    <div className="font-mono opacity-80">
                      {ev.startTime || 'Flexible'} · {ev.sessionType}
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <StatusText status={ev.displayStatus} />
                      {isStaff && (
                        <span className="font-mono tabular-nums">
                          {ev.presentCount + ev.lateCount}/{ev.assignedCount} attended
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : viewMode === 'week' ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((d) => {
            const iso = toIsoDate(d);
            const evs = eventsByDate.get(iso) || [];
            return (
              <Card key={iso} className="p-3 space-y-2.5 min-h-[220px]">
                <div className="border-b border-[#1E293B] pb-2">
                  <div className="text-xs font-medium text-[#94A3B8]">
                    {d.toLocaleDateString(undefined, { weekday: 'short' })}
                  </div>
                  <div className="text-sm font-mono tabular-nums font-semibold">{iso}</div>
                </div>
                {evs.length === 0 ? (
                  <p className="text-[11px] text-[#64748B]">No sessions</p>
                ) : (
                  <div className="space-y-2">
                    {evs.map((ev) => (
                      <div
                        key={ev.id}
                        className={`p-2 rounded-lg border text-[11px] space-y-1 ${getStatusColorClasses(
                          ev.displayStatus
                        )}`}
                      >
                        <div className="font-semibold truncate">{ev.title}</div>
                        <div className="font-mono opacity-80">{ev.startTime || '—'}</div>
                        <StatusText status={ev.displayStatus} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold font-mono">{selectedDay}</h3>
            <input
              type="date"
              value={selectedDay}
              onChange={(e) => {
                setSelectedDay(e.target.value);
                setCursorDate(new Date(`${e.target.value}T00:00:00`));
              }}
              className={`${inputClass} w-44`}
            />
          </div>
          {dayEvents.length === 0 ? (
            <EmptyState
              icon={CalendarRange}
              title="No sessions on this day"
              description="Select another date or switch to Weekly/Monthly view."
            />
          ) : (
            <div className="space-y-3">
              {dayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className={`p-4 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${getStatusColorClasses(
                    ev.displayStatus
                  )}`}
                >
                  <div className="space-y-1">
                    <div className="text-sm font-semibold">{ev.title}</div>
                    <div className="font-mono opacity-80">
                      {ev.startTime || 'Flexible'} {ev.endTime ? `– ${ev.endTime}` : ''} · {ev.sessionType} ·{' '}
                      {ev.mode}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    {isStaff && (
                      <span className="font-mono tabular-nums">
                        Present: {ev.presentCount} · Late: {ev.lateCount} · Absent: {ev.absentCount}
                      </span>
                    )}
                    <StatusText status={ev.displayStatus} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

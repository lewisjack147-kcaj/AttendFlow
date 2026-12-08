import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { QrCode, RefreshCw, Copy, Check, MapPin } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  Card,
  StatCard,
  StatusText,
  PrimaryButton,
  SecondaryButton,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
  inputClass,
  labelClass,
} from '../components/ui';

export function QrAttendancePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [sessions, setSessions] = useState<any[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState(searchParams.get('sessionId') || '');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [tokenInfo, setTokenInfo] = useState<{
    token: string;
    expiresAt: string;
    ttlSeconds: number;
    sessionTitle: string;
    requireLocation?: boolean;
    allowedRadiusMeters?: number;
  } | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [roster, setRoster] = useState<any[]>([]);
  const [telemetry, setTelemetry] = useState<{
    assignedCount: number;
    presentCount: number;
    remainingCount: number;
    recentCheckIns: any[];
  }>({ assignedCount: 0, presentCount: 0, remainingCount: 0, recentCheckIns: [] });
  const [copied, setCopied] = useState(false);

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/api/sessions')
      .then((list) => {
        const eligible = list.filter(
          (s: any) => s.status !== 'cancelled' && s.status !== 'archived' && !s.archivedAt
        );
        setSessions(eligible);
        if (!selectedSessionId && eligible.length > 0) {
          setSelectedSessionId(String(eligible[0].id));
        }
      })
      .catch((err) => setError(err.message || 'Failed to load sessions'))
      .finally(() => setLoading(false));
  }, []);

  const fetchLiveStatus = useCallback(async (sid: string) => {
    if (!sid) return;
    try {
      const [detail, statusRes] = await Promise.all([
        apiRequest(`/api/sessions/${sid}`),
        apiRequest(`/api/sessions/${sid}/qr/status`),
      ]);
      setRoster(detail.roster || []);
      setTelemetry({
        assignedCount: statusRes.assignedCount || 0,
        presentCount: statusRes.presentCount || 0,
        remainingCount: statusRes.remainingCount || 0,
        recentCheckIns: statusRes.recentCheckIns || [],
      });
    } catch {
      // ignore silent poll error
    }
  }, []);

  const generateQr = useCallback(async () => {
    if (!selectedSessionId) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await apiRequest(`/api/sessions/${selectedSessionId}/qr`, {
        method: 'POST',
        body: JSON.stringify(autoRotate ? { ttlSeconds: 30 } : {}),
      });
      const dataUrl = await QRCode.toDataURL(res.token, {
        width: 320,
        margin: 2,
        color: { dark: '#0B1120', light: '#FFFFFF' },
      });
      setTokenInfo(res);
      setQrDataUrl(dataUrl);
      setSecondsLeft(res.ttlSeconds);
      setTelemetry({
        assignedCount: res.assignedCount || 0,
        presentCount: res.presentCount || 0,
        remainingCount: res.remainingCount || 0,
        recentCheckIns: res.recentCheckIns || [],
      });
    } catch (err: any) {
      setError(err.message || 'Failed to generate QR code');
    } finally {
      setGenerating(false);
    }
  }, [selectedSessionId, autoRotate]);

  useEffect(() => {
    if (!selectedSessionId) return;
    setSearchParams({ sessionId: selectedSessionId }, { replace: true });
    setTokenInfo(null);
    setQrDataUrl(null);
    fetchLiveStatus(selectedSessionId);

    const interval = setInterval(() => fetchLiveStatus(selectedSessionId), 4000);
    return () => clearInterval(interval);
  }, [selectedSessionId, fetchLiveStatus, setSearchParams]);

  useEffect(() => {
    if (!tokenInfo) return;
    const timer = setInterval(() => {
      const diff = Math.max(0, Math.floor((new Date(tokenInfo.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0 && autoRotate && !generating) {
        void generateQr();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [tokenInfo, autoRotate, generating, generateQr]);

  const copyToken = async () => {
    if (!tokenInfo) return;
    await navigator.clipboard.writeText(tokenInfo.token);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const progressPct =
    tokenInfo && tokenInfo.ttlSeconds > 0
      ? Math.max(0, Math.min(100, Math.round((secondsLeft / tokenInfo.ttlSeconds) * 100)))
      : 0;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold font-display">Live QR Attendance Dashboard</h2>
        <p className="text-xs text-[#94A3B8] mt-1">
          Dynamic HMAC-signed QR check-in codes with 30-second auto-rotation and live attendance telemetry
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      <Card className="p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-4">
        <div className="flex-1">
          <label className={labelClass}>Active Session</label>
          <select
            value={selectedSessionId}
            onChange={(e) => setSelectedSessionId(e.target.value)}
            className={inputClass}
          >
            <option value="">Select a session...</option>
            {sessions.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.sessionDate} · {s.title}
                {s.requireLocation ? ` (Geofenced ${s.allowedRadiusMeters}m)` : ''}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer pb-2">
          <input
            type="checkbox"
            checked={autoRotate}
            onChange={(e) => setAutoRotate(e.target.checked)}
          />
          <span>Auto-rotate every 30s</span>
        </label>

        <PrimaryButton onClick={generateQr} disabled={!selectedSessionId || generating}>
          {tokenInfo ? <RefreshCw className="w-4 h-4" /> : <QrCode className="w-4 h-4" />}
          <span>{generating ? 'Generating...' : tokenInfo ? 'Rotate Now' : 'Start Live QR'}</span>
        </PrimaryButton>
      </Card>

      {selectedSessionId && (
        <div className="grid grid-cols-3 gap-4">
          <StatCard label="Assigned Students" value={telemetry.assignedCount} accent="royal" />
          <StatCard label="Present / Late" value={telemetry.presentCount} accent="emerald" />
          <StatCard label="Remaining" value={telemetry.remainingCount} accent="amber" />
        </div>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : !selectedSessionId ? (
        <EmptyState
          icon={QrCode}
          title="No active sessions"
          description="Create an upcoming session first to generate a QR check-in code."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-5 p-6 flex flex-col items-center text-center space-y-4">
            {qrDataUrl && tokenInfo ? (
              <>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-[#F8FAFC]">{tokenInfo.sessionTitle}</div>
                  {tokenInfo.requireLocation && (
                    <div className="inline-flex items-center gap-1 text-[11px] text-[#22D3EE]">
                      <MapPin className="w-3 h-3" />
                      <span>Geofence verified ({tokenInfo.allowedRadiusMeters}m radius)</span>
                    </div>
                  )}
                </div>

                <div className="p-4 bg-white rounded-xl shadow-lg">
                  <img src={qrDataUrl} alt="Session Attendance QR Code" className="w-60 h-60" />
                </div>

                <div className="w-full space-y-2">
                  <div className="h-1.5 w-full rounded-full bg-[#0B1120] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${
                        secondsLeft > 10 ? 'bg-[#22D3EE]' : 'bg-[#F59E0B]'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="text-xs font-mono tabular-nums">
                    {secondsLeft > 0 ? (
                      <span className="text-[#10B981]">
                        Rotating in {secondsLeft}s {autoRotate ? '(auto)' : ''}
                      </span>
                    ) : (
                      <span className="text-[#EF4444]">Rotating token...</span>
                    )}
                  </div>
                </div>

                <div className="w-full pt-2 border-t border-[#1E293B] flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#64748B] font-mono truncate">
                    {tokenInfo.token}
                  </span>
                  <SecondaryButton onClick={copyToken} className="text-xs px-2.5 py-1.5">
                    {copied ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy Code'}</span>
                  </SecondaryButton>
                </div>
              </>
            ) : (
              <div className="py-12 space-y-3">
                <QrCode className="w-10 h-10 text-[#22D3EE] mx-auto" />
                <p className="text-xs text-[#94A3B8]">
                  Click Start Live QR to display a 30-second auto-rotating session check-in code.
                </p>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-7 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Live Session Check-In Roster</h3>
                <p className="text-xs text-[#94A3B8]">Refreshes automatically every 4 seconds</p>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#22D3EE]">
                {telemetry.presentCount} / {roster.length} checked in
              </span>
            </div>

            {roster.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center">
                No students assigned to this session.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1E293B] text-[#64748B]">
                      <th className="py-2 font-medium">Student</th>
                      <th className="py-2 font-medium">Check-in Time</th>
                      <th className="py-2 font-medium">Method / Geo</th>
                      <th className="py-2 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]/60">
                    {roster.map((r) => (
                      <tr key={r.student.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#F8FAFC]">{r.student.fullName}</div>
                          <div className="text-[#64748B] font-mono">{r.student.studentCode}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[#94A3B8]">
                          {r.attendance?.checkInTime
                            ? new Date(r.attendance.checkInTime).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })
                            : '—'}
                        </td>
                        <td className="py-2.5 pr-3 text-[#94A3B8] capitalize">
                          {r.attendance?.markMethod || '—'}
                          {r.attendance?.distanceMeters != null
                            ? ` · ${r.attendance.distanceMeters}m`
                            : ''}
                        </td>
                        <td className="py-2.5 text-right">
                          <StatusText status={r.attendance?.status || 'unmarked'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { ScanLine, Camera, CameraOff, CheckCircle2, MapPin } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
import {
  Card,
  StatusText,
  PrimaryButton,
  SecondaryButton,
  AlertBanner,
  inputClass,
  labelClass,
} from '../components/ui';

export function ScanQrPage() {
  const { pushToast } = useToast();
  const [scanning, setScanning] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shareLocation, setShareLocation] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsLocationRetry, setNeedsLocationRetry] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        await scannerRef.current.clear();
      } catch {
        // ignore cleanup error
      }
      scannerRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const requestCoords = (): Promise<{ lat: number; lng: number } | null> => {
    if (!navigator.geolocation) {
      setError('Browser geolocation is unavailable. Ask your mentor for manual check-in.');
      return Promise.resolve(null);
    }
    setLocating(true);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setCoords(next);
          setShareLocation(true);
          setLocating(false);
          resolve(next);
        },
        (err) => {
          setLocating(false);
          setError(
            err.message ||
              'Location permission denied. Enable location access or ask your mentor for manual attendance.'
          );
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });
  };

  const submitToken = async (rawToken: string, explicitCoords?: { lat: number; lng: number } | null) => {
    if (submitting || !rawToken.trim()) return;
    setSubmitting(true);
    setError(null);
    setNeedsLocationRetry(false);
    setPendingToken(rawToken.trim());

    try {
      let activeCoords = explicitCoords ?? coords;
      if (shareLocation && !activeCoords) {
        activeCoords = await requestCoords();
      }

      const res = await apiRequest('/api/qr/scan', {
        method: 'POST',
        body: JSON.stringify({
          token: rawToken.trim(),
          tzOffsetMinutes: new Date().getTimezoneOffset(),
          ...(activeCoords ? { lat: activeCoords.lat, lng: activeCoords.lng } : {}),
        }),
      });
      setResult(res);
      setManualToken('');
      setPendingToken(null);
      await stopCamera();
      pushToast({
        variant: 'success',
        title: 'Attendance Recorded',
        message: `Checked in to ${res.session.title} (${res.status.toUpperCase()})`,
      });
    } catch (err: any) {
      if (err.data?.requiresLocation) {
        setNeedsLocationRetry(true);
      }
      setError(err.message || 'QR verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleShareLocationAndRetry = async () => {
    const freshCoords = await requestCoords();
    if (freshCoords && pendingToken) {
      await submitToken(pendingToken, freshCoords);
    }
  };

  const startCamera = async () => {
    setError(null);
    setResult(null);
    setNeedsLocationRetry(false);
    try {
      const scanner = new Html5Qrcode('qr-reader-region');
      scannerRef.current = scanner;
      setScanning(true);
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          void submitToken(decodedText);
        },
        () => {
          // ignore per-frame decode miss
        }
      );
    } catch (err: any) {
      setScanning(false);
      setError(
        err?.message ||
          'Unable to access device camera. You can still paste the session check-in code below.'
      );
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitToken(manualToken);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-semibold font-display">Scan Attendance QR Code</h2>
        <p className="text-xs text-[#94A3B8] mt-1">
          Point your camera at the mentor&apos;s live rotating QR code to verify your check-in
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {needsLocationRetry && (
        <Card className="p-4 border-[#22D3EE]/35 bg-[#101A2E] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="text-xs text-[#CBD5E1] space-y-0.5">
            <div className="font-semibold text-[#22D3EE] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" />
              <span>Venue Location Verification Required</span>
            </div>
            <p className="text-[#94A3B8]">
              Share your current coordinates once to verify you are within the offline session venue radius.
            </p>
          </div>
          <PrimaryButton onClick={handleShareLocationAndRetry} disabled={locating || submitting}>
            {locating ? 'Locating...' : 'Share Location & Check In'}
          </PrimaryButton>
        </Card>
      )}

      {result && (
        <Card className="p-6 border-[#10B981]/40 bg-[#10B981]/10 space-y-3">
          <div className="flex items-center gap-2 text-[#10B981] font-semibold text-sm">
            <CheckCircle2 className="w-5 h-5" />
            <span>Attendance Recorded Successfully</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs pt-2">
            <div>
              <div className="text-[#94A3B8]">Session</div>
              <div className="text-[#F8FAFC] font-medium mt-0.5">{result.session.title}</div>
            </div>
            <div>
              <div className="text-[#94A3B8]">Status</div>
              <div className="mt-0.5">
                <StatusText status={result.status} />
              </div>
            </div>
            <div>
              <div className="text-[#94A3B8]">Check-in Time</div>
              <div className="font-mono text-[#F8FAFC] mt-0.5">
                {new Date(result.record.checkInTime).toLocaleTimeString()}
              </div>
            </div>
            <div>
              <div className="text-[#94A3B8]">Late Duration</div>
              <div className="font-mono text-[#F8FAFC] mt-0.5">
                {result.lateMinutes > 0 ? `${result.lateMinutes} minutes` : 'On time'}
              </div>
            </div>
            {result.distanceMeters != null && (
              <div className="col-span-2 text-[#22D3EE] font-mono">
                Venue proximity verified: {result.distanceMeters}m from session point
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Optional Opt-In Location Consent Card */}
      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <label className="flex items-center gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
          <input
            type="checkbox"
            checked={shareLocation}
            onChange={(e) => {
              const checked = e.target.checked;
              setShareLocation(checked);
              if (checked && !coords) {
                void requestCoords();
              }
            }}
          />
          <MapPin className="w-4 h-4 text-[#22D3EE] shrink-0" />
          <span>Include opt-in venue location (for geofenced offline sessions)</span>
        </label>
        {coords && (
          <span className="text-[11px] font-mono text-[#10B981]">
            Ready ({coords.lat.toFixed(4)}, {coords.lng.toFixed(4)})
          </span>
        )}
      </Card>

      <Card className="p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ScanLine className="w-4 h-4 text-[#22D3EE]" />
            <span>Camera Scanner</span>
          </div>
          {!scanning ? (
            <PrimaryButton onClick={startCamera}>
              <Camera className="w-4 h-4" />
              <span>Start Camera</span>
            </PrimaryButton>
          ) : (
            <SecondaryButton onClick={() => void stopCamera()}>
              <CameraOff className="w-4 h-4" />
              <span>Stop Camera</span>
            </SecondaryButton>
          )}
        </div>

        <div
          id="qr-reader-region"
          className="w-full min-h-[260px] rounded-xl bg-[#0B1120] border border-[#1E293B] overflow-hidden flex items-center justify-center"
        >
          {!scanning && (
            <p className="text-xs text-[#64748B] px-6 text-center">
              Camera preview is inactive. Click Start Camera to scan a session QR code.
            </p>
          )}
        </div>
      </Card>

      <Card className="p-6">
        <form onSubmit={handleManualSubmit} className="space-y-3">
          <label className={labelClass}>Manual Check-In Token Fallback</label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={manualToken}
              onChange={(e) => setManualToken(e.target.value)}
              placeholder="Paste signed session QR code token..."
              className={`${inputClass} font-mono`}
            />
            <PrimaryButton type="submit" disabled={submitting || !manualToken.trim()}>
              {submitting ? 'Verifying...' : 'Verify & Check In'}
            </PrimaryButton>
          </div>
        </form>
      </Card>
    </div>
  );
}

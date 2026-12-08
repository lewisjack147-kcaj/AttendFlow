import { ShieldCheck, QrCode, CalendarCheck2, BarChart3 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AlertBanner, PrimaryButton } from '../components/ui';

export function LoginPage() {
  const { signInWithGoogle, authError, loading } = useAuth();

  return (
    <div className="min-h-screen bg-[#0B1120] text-[#F8FAFC] flex flex-col justify-between">
      <header className="px-6 sm:px-10 h-16 flex items-center justify-between border-b border-[#1E293B] bg-[#101A2E]/60">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[#3B82F6] flex items-center justify-center text-white text-xs font-bold font-display">
            AF
          </div>
          <span className="text-lg font-bold tracking-tight font-display">AttendFlow</span>
        </div>
        <span className="text-xs text-[#94A3B8]">Internship Attendance Platform</span>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6 py-4">
            <div className="space-y-3">
              <p className="text-xs font-medium text-[#22D3EE] tracking-wide">
                Smart Internship Attendance Management System
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-balance">
                Precision attendance tracking across batches, sessions, and mentors.
              </h1>
              <p className="text-sm sm:text-base text-[#94A3B8] max-w-xl leading-relaxed">
                Manage multiple daily training sessions with independent attendance records,
                auto-rotating QR verification, late-arrival analytics, leave workflows,
                and security audit logging.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-[#151F32] border border-[#1E293B] hover:border-[#3B82F6]/35 transition-colors space-y-1.5">
                <QrCode className="w-4 h-4 text-[#22D3EE]" />
                <h2 className="text-sm font-semibold">Rotating QR & Geofencing</h2>
                <p className="text-xs text-[#94A3B8]">
                  Dynamic HMAC-signed QR codes with optional radius verification and replay protection.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#151F32] border border-[#1E293B] hover:border-[#3B82F6]/35 transition-colors space-y-1.5">
                <CalendarCheck2 className="w-4 h-4 text-[#3B82F6]" />
                <h2 className="text-sm font-semibold">Multi-Session Days</h2>
                <p className="text-xs text-[#94A3B8]">
                  Track morning standups, workshops, and reviews independently on the same date.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#151F32] border border-[#1E293B] hover:border-[#3B82F6]/35 transition-colors space-y-1.5">
                <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                <h2 className="text-sm font-semibold">Security & Immutable Audit</h2>
                <p className="text-xs text-[#94A3B8]">
                  Role-isolated Admin, Mentor, and Student workspaces with full correction and security logs.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#151F32] border border-[#1E293B] hover:border-[#3B82F6]/35 transition-colors space-y-1.5">
                <BarChart3 className="w-4 h-4 text-[#22D3EE]" />
                <h2 className="text-sm font-semibold">Smart Analytics & Exports</h2>
                <p className="text-xs text-[#94A3B8]">
                  Attendance heatmaps, trend detection, low-attendance alerts, Excel and PDF exports.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex items-center">
            <div className="w-full bg-[#151F32] border border-[#1E293B] rounded-xl p-6 sm:p-8 space-y-6 shadow-xl">
              <div className="space-y-2">
                <h2 className="text-xl font-semibold font-display">Sign in to AttendFlow</h2>
                <p className="text-sm text-[#94A3B8]">
                  Authenticate with your Google account to access your assigned Admin, Mentor, or Student workspace.
                </p>
              </div>

              {authError && <AlertBanner variant="error" message={authError} />}

              <PrimaryButton
                onClick={signInWithGoogle}
                disabled={loading}
                className="w-full py-2.5"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="currentColor"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>Continue with Google</span>
              </PrimaryButton>

              <div className="pt-4 border-t border-[#1E293B] text-xs text-[#64748B] space-y-1.5">
                <p>Access is scoped automatically by your verified organization role.</p>
                <p>Students who sign in for the first time are registered automatically.</p>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-6 sm:px-10 py-4 border-t border-[#1E293B] text-xs text-[#64748B] flex items-center justify-between">
        <span>AttendFlow</span>
        <span>PostgreSQL &amp; Role-Based Access Control</span>
      </footer>
    </div>
  );
}

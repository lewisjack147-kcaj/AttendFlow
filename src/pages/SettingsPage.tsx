import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  Card,
  StatusText,
  PrimaryButton,
  AlertBanner,
  LoadingSkeleton,
  inputClass,
  labelClass,
} from '../components/ui';

export function SettingsPage() {
  const { me, refreshMe } = useAuth();
  const { pushToast } = useToast();
  const isAdmin = me?.effectiveRole === 'admin';

  const [profileForm, setProfileForm] = useState({
    fullName: '',
    phone: '',
    collegeName: '',
    course: '',
  });
  const [policyForm, setPolicyForm] = useState({
    lowAttendanceThreshold: 75,
    warningThreshold: 80,
    goodThreshold: 90,
    lateGraceMinutes: 10,
    includeExcusedInDenominator: false,
    includeLeaveInDenominator: false,
    qrExpirySeconds: 45,
  });
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    setProfileForm({
      fullName: me.profile.fullName || '',
      phone: me.studentRecord?.phone || me.mentorRecord?.phone || '',
      collegeName: me.studentRecord?.collegeName || '',
      course: me.studentRecord?.course || '',
    });
    setPolicyForm(me.policy);

    if (isAdmin) {
      apiRequest('/api/profiles')
        .then((res) => setAccounts(res))
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [me, isAdmin]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest('/api/me', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      await refreshMe();
      setSuccess('Profile updated.');
      pushToast({ variant: 'success', message: 'Profile saved.' });
    } catch (err: any) {
      setError(err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiRequest('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(policyForm),
      });
      await refreshMe();
      setSuccess('Attendance & QR policies updated.');
      pushToast({ variant: 'success', message: 'Attendance & QR policy updated.' });
    } catch (err: any) {
      setError(err.message || 'Failed to save policy settings');
    } finally {
      setSaving(false);
    }
  };

  const updateAccount = async (id: number, patch: { role?: string; isActive?: boolean }) => {
    setError(null);
    try {
      const updated = await apiRequest(`/api/profiles/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setAccounts((prev) => prev.map((a) => (a.id === id ? updated : a)));
      setSuccess('User account permissions updated.');
      pushToast({ variant: 'success', message: 'Account permissions updated.' });
    } catch (err: any) {
      setError(err.message || 'Failed to update account');
    }
  };

  if (loading) return <LoadingSkeleton rows={5} />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-semibold font-display">Profile &amp; System Settings</h2>
        <p className="text-xs text-[#94A3B8] mt-1">
          Manage your profile details{isAdmin ? ', attendance calculation thresholds, and user access roles' : ''}
        </p>
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}
      {success && <AlertBanner variant="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Profile Settings */}
      <Card className="p-6">
        <h3 className="text-sm font-semibold mb-4">My Profile</h3>
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Full Name</label>
              <input
                type="text"
                required
                value={profileForm.fullName}
                onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Phone Number</label>
              <input
                type="text"
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                className={inputClass}
              />
            </div>
            {me?.effectiveRole === 'student' && (
              <>
                <div>
                  <label className={labelClass}>College Name</label>
                  <input
                    type="text"
                    value={profileForm.collegeName}
                    onChange={(e) => setProfileForm({ ...profileForm, collegeName: e.target.value })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Course</label>
                  <input
                    type="text"
                    value={profileForm.course}
                    onChange={(e) => setProfileForm({ ...profileForm, course: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </>
            )}
          </div>
          <div className="flex justify-end">
            <PrimaryButton type="submit" disabled={saving}>
              Save Profile
            </PrimaryButton>
          </div>
        </form>
      </Card>

      {/* Admin Attendance & QR Policy */}
      {isAdmin && (
        <Card className="p-6">
          <h3 className="text-sm font-semibold mb-4">Attendance Policy &amp; QR Security</h3>
          <form onSubmit={savePolicy} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Critical / Alert Threshold (%)</label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={policyForm.lowAttendanceThreshold}
                  onChange={(e) =>
                    setPolicyForm({ ...policyForm, lowAttendanceThreshold: Number(e.target.value) })
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>Normal Threshold (%)</label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={policyForm.warningThreshold}
                  onChange={(e) =>
                    setPolicyForm({ ...policyForm, warningThreshold: Number(e.target.value) })
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>Good Threshold (%)</label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={policyForm.goodThreshold}
                  onChange={(e) =>
                    setPolicyForm({ ...policyForm, goodThreshold: Number(e.target.value) })
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>Late Arrival Grace (minutes)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={policyForm.lateGraceMinutes}
                  onChange={(e) =>
                    setPolicyForm({ ...policyForm, lateGraceMinutes: Number(e.target.value) })
                  }
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>QR Code Expiry (seconds)</label>
                <input
                  type="number"
                  min={15}
                  max={3600}
                  value={policyForm.qrExpirySeconds}
                  onChange={(e) =>
                    setPolicyForm({ ...policyForm, qrExpirySeconds: Number(e.target.value) })
                  }
                  className={`${inputClass} font-mono`}
                />
                <p className="text-[11px] text-[#64748B] mt-1">
                  30–60s recommended for live QR auto-rotation
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-2 text-xs text-[#CBD5E1]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyForm.includeExcusedInDenominator}
                  onChange={(e) =>
                    setPolicyForm({ ...policyForm, includeExcusedInDenominator: e.target.checked })
                  }
                />
                <span>Include Excused sessions in attendance percentage denominator</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policyForm.includeLeaveInDenominator}
                  onChange={(e) =>
                    setPolicyForm({ ...policyForm, includeLeaveInDenominator: e.target.checked })
                  }
                />
                <span>Include Approved Leave sessions in attendance percentage denominator</span>
              </label>
            </div>

            <div className="flex justify-end">
              <PrimaryButton type="submit" disabled={saving}>
                Update Policy
              </PrimaryButton>
            </div>
          </form>
        </Card>
      )}

      {/* Admin User Account Role Management */}
      {isAdmin && accounts.length > 0 && (
        <Card className="p-6 space-y-4">
          <h3 className="text-sm font-semibold">Registered User Accounts</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E293B] text-[#64748B]">
                  <th className="py-2.5 font-medium">User</th>
                  <th className="py-2.5 font-medium">Role</th>
                  <th className="py-2.5 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Access Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]/60">
                {accounts.map((acc) => (
                  <tr key={acc.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-[#F8FAFC]">{acc.fullName}</div>
                      <div className="text-[#64748B]">{acc.email}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <select
                        aria-label={`Role for ${acc.email}`}
                        value={acc.role}
                        disabled={acc.id === me?.profile.id}
                        onChange={(e) => updateAccount(acc.id, { role: e.target.value })}
                        className="bg-[#0B1120] border border-[#1E293B] rounded-lg px-2 py-1 text-xs"
                      >
                        <option value="admin">Admin</option>
                        <option value="mentor">Mentor</option>
                        <option value="student">Student</option>
                      </select>
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusText status={acc.isActive ? 'active' : 'inactive'} />
                    </td>
                    <td className="py-2.5 text-right">
                      {acc.id !== me?.profile.id && (
                        <button
                          type="button"
                          onClick={() => updateAccount(acc.id, { isActive: !acc.isActive })}
                          className="text-xs text-[#60A5FA] hover:underline"
                        >
                          {acc.isActive ? 'Deactivate' : 'Activate'}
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
    </div>
  );
}

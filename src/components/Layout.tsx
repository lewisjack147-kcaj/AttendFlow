import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Layers,
  CalendarDays,
  ClipboardCheck,
  QrCode,
  ScanLine,
  FileBarChart2,
  CalendarRange,
  FileText,
  History,
  ShieldAlert,
  Bell,
  Settings,
  UserCircle,
  LogOut,
  Menu,
  X,
  Eye,
  CheckCheck,
} from 'lucide-react';
import { useAuth, UserRole } from '../contexts/AuthContext';
import { apiRequest } from '../lib/api';
import { OfflineIndicator, PWAInstallButton } from './PWAInstall';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface QuickNotification {
  id: number;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

function getNavItems(role: UserRole, unread: number): NavItem[] {
  if (role === 'admin') {
    return [
      { label: 'Dashboard', to: '/admin', icon: LayoutDashboard },
      { label: 'Students', to: '/students', icon: Users },
      { label: 'Mentors', to: '/mentors', icon: UserCheck },
      { label: 'Batches', to: '/batches', icon: Layers },
      { label: 'Sessions', to: '/sessions', icon: CalendarDays },
      { label: 'Attendance Records', to: '/attendance', icon: ClipboardCheck },
      { label: 'QR Attendance', to: '/qr-attendance', icon: QrCode },
      { label: 'Attendance History', to: '/audit-history', icon: History },
      { label: 'Security & Activity', to: '/security', icon: ShieldAlert },
      { label: 'Analytics & Reports', to: '/reports', icon: FileBarChart2 },
      { label: 'Leave Management', to: '/leaves', icon: FileText },
      { label: 'Notifications', to: '/notifications', icon: Bell, badge: unread },
      { label: 'Settings', to: '/settings', icon: Settings },
    ];
  }
  if (role === 'mentor') {
    return [
      { label: 'Dashboard', to: '/mentor', icon: LayoutDashboard },
      { label: 'My Students', to: '/students', icon: Users },
      { label: 'Sessions', to: '/sessions', icon: CalendarDays },
      { label: 'Mark Attendance', to: '/attendance', icon: ClipboardCheck },
      { label: 'QR Attendance', to: '/qr-attendance', icon: QrCode },
      { label: 'Attendance History', to: '/audit-history', icon: History },
      { label: 'Attendance Calendar', to: '/calendar', icon: CalendarRange },
      { label: 'Leave Requests', to: '/leaves', icon: FileText },
      { label: 'Analytics & Reports', to: '/reports', icon: FileBarChart2 },
      { label: 'Notifications', to: '/notifications', icon: Bell, badge: unread },
      { label: 'Settings', to: '/settings', icon: Settings },
    ];
  }
  return [
    { label: 'My Dashboard', to: '/student', icon: LayoutDashboard },
    { label: 'My Sessions', to: '/sessions', icon: CalendarDays },
    { label: 'My Attendance', to: '/my-attendance', icon: ClipboardCheck },
    { label: 'Scan QR Code', to: '/scan-qr', icon: ScanLine },
    { label: 'Attendance Calendar', to: '/calendar', icon: CalendarRange },
    { label: 'Apply for Leave', to: '/apply-leave', icon: FileText },
    { label: 'Leave History', to: '/leave-history', icon: History },
    { label: 'Notifications', to: '/notifications', icon: Bell, badge: unread },
    { label: 'My Profile', to: '/profile', icon: UserCircle },
  ];
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { me, logout, preview, setPreview, refreshMe } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [recentNotifs, setRecentNotifs] = useState<QuickNotification[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  if (!me) return null;

  const role = me.effectiveRole;
  const navItems = getNavItems(role, me.unreadNotifications);

  const currentTitle =
    navItems.find((item) => location.pathname === item.to || location.pathname.startsWith(item.to + '/'))
      ?.label || 'AttendFlow';

  const openNotifDropdown = async () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) {
      setLoadingNotifs(true);
      try {
        const list = await apiRequest<QuickNotification[]>('/api/notifications');
        setRecentNotifs(list.slice(0, 6));
      } catch {
        // Ignore silent fetch error in quick popover
      } finally {
        setLoadingNotifs(false);
      }
    }
  };

  const markQuickRead = async (id: number) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setRecentNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      await refreshMe();
    } catch {
      // Ignore
    }
  };

  const markAllQuickRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      setRecentNotifs((prev) => prev.map((n) => ({ ...n, isRead: true })));
      await refreshMe();
    } catch {
      // Ignore
    }
  };

  const handlePreviewChange = (nextRole: '' | 'mentor' | 'student') => {
    if (!nextRole) {
      setPreview({ role: '', entityId: null });
      navigate('/admin');
      return;
    }
    if (nextRole === 'mentor') {
      const firstId = me.previewOptions?.mentors[0]?.id ?? null;
      setPreview({ role: 'mentor', entityId: firstId });
      navigate('/mentor');
    } else {
      const firstId = me.previewOptions?.students[0]?.id ?? null;
      setPreview({ role: 'student', entityId: firstId });
      navigate('/student');
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#101A2E] border-r border-[#1E293B]">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#1E293B] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#3B82F6] flex items-center justify-center text-white text-xs font-bold font-display shrink-0">
            AF
          </div>
          <span className="text-lg font-bold tracking-tight text-[#F8FAFC] font-display whitespace-nowrap">
            AttendFlow
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#94A3B8] hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                  isActive
                    ? 'bg-[#3B82F6]/15 text-[#22D3EE] border border-[#3B82F6]/30'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#151F32] border border-transparent'
                }`
              }
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="text-xs font-mono tabular-nums text-[#22D3EE] ml-2">
                  {item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#1E293B] space-y-3 shrink-0">
        <div className="flex items-center gap-3">
          {me.profile.avatarUrl ? (
            <img
              src={me.profile.avatarUrl}
              alt={me.profile.fullName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-[#334155]"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-[#151F32] border border-[#1E293B] flex items-center justify-center text-xs font-semibold text-[#22D3EE]">
              {me.profile.fullName.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-[#F8FAFC] truncate">{me.profile.fullName}</div>
            <div className="text-xs text-[#94A3B8] capitalize truncate">
              {me.effectiveRole}
              {me.isPreviewMode ? ' · Preview' : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={logout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-white bg-[#151F32] hover:bg-[#1E293B] border border-[#1E293B] transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B1120] text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <OfflineIndicator />

        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[#1E293B] bg-[#0B1120]/95 backdrop-blur-xs sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#151F32]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] hidden sm:inline">AttendFlow</span>
              <span className="text-[#334155] hidden sm:inline">/</span>
              <h1 className="font-semibold text-[#F8FAFC] truncate">{currentTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />

            {me.profile.role === 'admin' && me.previewOptions && (
              <div className="hidden md:flex items-center gap-2 text-xs">
                <Eye className="w-3.5 h-3.5 text-[#22D3EE]" />
                <select
                  aria-label="Switch workspace role view"
                  value={preview.role}
                  onChange={(e) => handlePreviewChange(e.target.value as '' | 'mentor' | 'student')}
                  className="bg-[#151F32] border border-[#1E293B] text-[#F8FAFC] rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#3B82F6]"
                >
                  <option value="">Admin Workspace</option>
                  <option value="mentor" disabled={me.previewOptions.mentors.length === 0}>
                    Preview Mentor View
                  </option>
                  <option value="student" disabled={me.previewOptions.students.length === 0}>
                    Preview Student View
                  </option>
                </select>
                {preview.role === 'mentor' && me.previewOptions.mentors.length > 0 && (
                  <select
                    aria-label="Select mentor to preview"
                    value={preview.entityId ?? ''}
                    onChange={(e) =>
                      setPreview({ role: 'mentor', entityId: Number(e.target.value) })
                    }
                    className="bg-[#151F32] border border-[#1E293B] text-[#F8FAFC] rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#3B82F6] max-w-[160px]"
                  >
                    {me.previewOptions.mentors.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName}
                      </option>
                    ))}
                  </select>
                )}
                {preview.role === 'student' && me.previewOptions.students.length > 0 && (
                  <select
                    aria-label="Select student to preview"
                    value={preview.entityId ?? ''}
                    onChange={(e) =>
                      setPreview({ role: 'student', entityId: Number(e.target.value) })
                    }
                    className="bg-[#151F32] border border-[#1E293B] text-[#F8FAFC] rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#3B82F6] max-w-[160px]"
                  >
                    {me.previewOptions.students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={openNotifDropdown}
                className="relative p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#151F32] border border-transparent hover:border-[#1E293B] transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {me.unreadNotifications > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#3B82F6] text-white text-[10px] font-mono tabular-nums flex items-center justify-center">
                    {me.unreadNotifications > 99 ? '99+' : me.unreadNotifications}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#151F32] border border-[#1E293B] rounded-xl shadow-2xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-[#1E293B] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F8FAFC]">Notification Centre</span>
                    <div className="flex items-center gap-3">
                      {me.unreadNotifications > 0 && (
                        <button
                          type="button"
                          onClick={markAllQuickRead}
                          className="text-[11px] text-[#22D3EE] hover:underline inline-flex items-center gap-1"
                        >
                          <CheckCheck className="w-3 h-3" />
                          Mark all read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate('/notifications');
                        }}
                        className="text-[11px] text-[#3B82F6] hover:underline"
                      >
                        View all
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#1E293B]">
                    {loadingNotifs ? (
                      <div className="p-4 text-xs text-[#94A3B8]">Loading notifications...</div>
                    ) : recentNotifs.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#94A3B8]">No notifications yet.</div>
                    ) : (
                      recentNotifs.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            if (!n.isRead) void markQuickRead(n.id);
                          }}
                          className={`px-4 py-3 cursor-pointer hover:bg-[#101A2E] transition-colors ${
                            !n.isRead ? 'bg-[#3B82F6]/5' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[#F8FAFC] truncate">{n.title}</span>
                            {!n.isRead && (
                              <span className="text-[10px] font-medium text-[#22D3EE] shrink-0">Unread</span>
                            )}
                          </div>
                          <p className="text-xs text-[#94A3B8] mt-1 line-clamp-2">{n.message}</p>
                          <div className="text-[10px] text-[#64748B] font-mono mt-1">
                            {new Date(n.createdAt).toLocaleString()}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <motion.div
            key={location.pathname}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}

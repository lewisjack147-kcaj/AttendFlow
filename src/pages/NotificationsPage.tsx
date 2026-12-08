import { useEffect, useState } from 'react';
import { Bell, CheckCheck, Send } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  Card,
  PrimaryButton,
  SecondaryButton,
  AlertBanner,
  LoadingSkeleton,
  EmptyState,
} from '../components/ui';

type CategoryFilter = 'all' | 'session' | 'attendance' | 'leave' | 'alert';

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'session', label: 'Sessions' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'leave', label: 'Leave' },
  { id: 'alert', label: 'Alerts' },
];

const CATEGORY_ACCENT: Record<string, string> = {
  session: 'text-[#22D3EE]',
  attendance: 'text-[#3B82F6]',
  leave: 'text-[#A78BFA]',
  alert: 'text-[#F59E0B]',
};

export function NotificationsPage() {
  const { me, refreshMe } = useAuth();
  const { pushToast } = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [loading, setLoading] = useState(true);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isStaff = me?.effectiveRole === 'admin' || me?.effectiveRole === 'mentor';

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<any[]>('/api/notifications');
      setItems(res);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  const markRead = async (id: number) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      await refreshMe();
    } catch (err: any) {
      setError(err.message || 'Failed to mark as read');
    }
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      await refreshMe();
      pushToast({ variant: 'success', message: 'All notifications marked as read.' });
    } catch (err: any) {
      setError(err.message || 'Failed to mark all as read');
    }
  };

  const sendUpcomingReminders = async () => {
    setSendingReminders(true);
    try {
      const res = await apiRequest<{ sessionsScanned: number; remindersSent: number }>(
        '/api/notifications/send-reminders',
        { method: 'POST' }
      );
      pushToast({
        variant: 'success',
        title: 'Session Reminders Dispatched',
        message: `Scanned ${res.sessionsScanned} upcoming session(s) and sent ${res.remindersSent} student reminder(s).`,
      });
      await loadNotifications();
    } catch (err: any) {
      pushToast({
        variant: 'error',
        message: err.message || 'Failed to dispatch reminders',
      });
    } finally {
      setSendingReminders(false);
    }
  };

  const unreadCount = items.filter((i) => !i.isRead).length;
  const filteredItems = items.filter((i) =>
    category === 'all' ? true : (i.category || 'alert') === category
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold font-display">Notifications</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            Session reminders, attendance confirmations, leave updates, and low-attendance alerts
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {isStaff && (
            <PrimaryButton
              onClick={sendUpcomingReminders}
              disabled={sendingReminders}
              className="text-xs"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingReminders ? 'Sending...' : 'Send Session Reminders'}</span>
            </PrimaryButton>
          )}
          {unreadCount > 0 && (
            <SecondaryButton onClick={markAllRead} className="text-xs">
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark All Read</span>
            </SecondaryButton>
          )}
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-2">
        {CATEGORY_TABS.map((t) => {
          const count =
            t.id === 'all'
              ? items.length
              : items.filter((i) => (i.category || 'alert') === t.id).length;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setCategory(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                category === t.id
                  ? 'bg-[#3B82F6]/15 text-[#F8FAFC] border-[#3B82F6]/40'
                  : 'bg-[#101A2E] text-[#94A3B8] border-[#1E293B] hover:text-[#F8FAFC]'
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={category === 'all' ? 'No notifications yet' : `No ${category} notifications`}
          description="You are all caught up. Important session and attendance updates will appear here."
        />
      ) : (
        <Card className="divide-y divide-[#1E293B] overflow-hidden">
          {filteredItems.map((n) => {
            const cat = n.category || 'alert';
            const catColor = CATEGORY_ACCENT[cat] || 'text-[#94A3B8]';
            return (
              <div
                key={n.id}
                className={`p-4 flex items-start justify-between gap-4 transition-colors ${
                  n.isRead ? 'opacity-70' : 'bg-[#3B82F6]/5'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-medium uppercase tracking-wider text-[11px] ${catColor}`}>
                      {cat}
                    </span>
                    <span className="text-[#64748B]">·</span>
                    <span className="font-semibold text-[#F8FAFC]">{n.title}</span>
                    <span className="text-[#64748B]">·</span>
                    <span className="text-[#64748B] font-mono tabular-nums">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">{n.message}</p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="text-xs text-[#22D3EE] hover:underline whitespace-nowrap shrink-0"
                  >
                    Mark read
                  </button>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}

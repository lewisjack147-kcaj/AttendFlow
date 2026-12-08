import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth, UserRole } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { Layout } from './components/Layout';
import { LoadingSkeleton } from './components/ui';
import { LoginPage } from './pages/LoginPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { MentorDashboard } from './pages/MentorDashboard';
import { StudentDashboard } from './pages/StudentDashboard';
import { StudentsPage } from './pages/StudentsPage';
import { StudentDetailPage } from './pages/StudentDetailPage';
import { MentorsPage } from './pages/MentorsPage';
import { BatchesPage } from './pages/BatchesPage';
import { SessionsPage } from './pages/SessionsPage';
import { AttendancePage } from './pages/AttendancePage';
import { QrAttendancePage } from './pages/QrAttendancePage';
import { ScanQrPage } from './pages/ScanQrPage';
import { LeavesPage } from './pages/LeavesPage';
import { MyAttendancePage } from './pages/MyAttendancePage';
import { CalendarPage } from './pages/CalendarPage';
import { AuditHistoryPage } from './pages/AuditHistoryPage';
import { SecurityAuditPage } from './pages/SecurityAuditPage';
import { ReportsPage } from './pages/ReportsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SettingsPage } from './pages/SettingsPage';

function HomeRedirect() {
  const { me } = useAuth();
  if (!me) return <Navigate to="/login" replace />;
  if (me.effectiveRole === 'admin') return <Navigate to="/admin" replace />;
  if (me.effectiveRole === 'mentor') return <Navigate to="/mentor" replace />;
  return <Navigate to="/student" replace />;
}

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}) {
  const { me, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B1120] p-8 max-w-4xl mx-auto">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }
  if (!me) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(me.effectiveRole)) {
    return <HomeRedirect />;
  }
  return <Layout>{children}</Layout>;
}

function AppRoutes() {
  const { me, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B1120] p-8 max-w-4xl mx-auto flex flex-col justify-center">
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={me ? <HomeRedirect /> : <LoginPage />} />
      <Route path="/" element={<HomeRedirect />} />

      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={['admin']}>
            <AdminDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/mentor"
        element={
          <ProtectedRoute allowedRoles={['mentor']}>
            <MentorDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student"
        element={
          <ProtectedRoute allowedRoles={['student']}>
            <StudentDashboard />
          </ProtectedRoute>
        }
      />

      <Route
        path="/students"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor']}>
            <StudentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/students/:id"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor', 'student']}>
            <StudentDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/mentors"
        element={
          <ProtectedRoute allowedRoles={['admin']}>
            <MentorsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/batches"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor']}>
            <BatchesPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/sessions"
        element={
          <ProtectedRoute>
            <SessionsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/attendance"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor']}>
            <AttendancePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/qr-attendance"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor']}>
            <QrAttendancePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/audit-history"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor']}>
            <AuditHistoryPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/my-attendance"
        element={
          <ProtectedRoute allowedRoles={['student']}>
            <MyAttendancePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/scan-qr"
        element={
          <ProtectedRoute allowedRoles={['student']}>
            <ScanQrPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/calendar"
        element={
          <ProtectedRoute>
            <CalendarPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/leaves"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor']}>
            <LeavesPage mode="manage" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/apply-leave"
        element={
          <ProtectedRoute allowedRoles={['student']}>
            <LeavesPage mode="apply" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/leave-history"
        element={
          <ProtectedRoute allowedRoles={['student']}>
            <LeavesPage mode="history" />
          </ProtectedRoute>
        }
      />

      <Route
        path="/security"
        element={
          <ProtectedRoute allowedRoles={['admin']}>
            <SecurityAuditPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedRoute allowedRoles={['admin', 'mentor']}>
            <ReportsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/notifications"
        element={
          <ProtectedRoute>
            <NotificationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <SettingsPage />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}

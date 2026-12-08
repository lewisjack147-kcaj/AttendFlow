import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { onIdTokenChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiRequest, configureApiClient, PreviewContext } from '../lib/api';

export type UserRole = 'admin' | 'mentor' | 'student';

export interface PolicySettings {
  lowAttendanceThreshold: number;
  warningThreshold: number;
  goodThreshold: number;
  lateGraceMinutes: number;
  includeExcusedInDenominator: boolean;
  includeLeaveInDenominator: boolean;
  qrExpirySeconds: number;
}

export interface MeResponse {
  profile: {
    id: number;
    uid: string;
    email: string;
    fullName: string;
    avatarUrl: string | null;
    role: UserRole;
    isActive: boolean;
  };
  effectiveRole: UserRole;
  effectiveMentorId: number | null;
  effectiveStudentId: number | null;
  isPreviewMode: boolean;
  studentRecord: any | null;
  mentorRecord: any | null;
  policy: PolicySettings;
  unreadNotifications: number;
  previewOptions: {
    mentors: Array<{ id: number; fullName: string; mentorCode: string }>;
    students: Array<{ id: number; fullName: string; studentCode: string }>;
  } | null;
}

interface AuthContextValue {
  firebaseUser: User | null;
  me: MeResponse | null;
  loading: boolean;
  authError: string | null;
  preview: PreviewContext;
  setPreview: (p: PreviewContext) => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [preview, setPreviewState] = useState<PreviewContext>({ role: '', entityId: null });

  const tokenRef = useRef<string | null>(null);
  const userRef = useRef<User | null>(null);
  const previewRef = useRef<PreviewContext>(preview);

  previewRef.current = preview;

  configureApiClient(
    async () => {
      if (userRef.current) {
        try {
          const fresh = await userRef.current.getIdToken();
          tokenRef.current = fresh;
          return fresh;
        } catch {
          return tokenRef.current;
        }
      }
      return tokenRef.current;
    },
    () => previewRef.current
  );

  const fetchMe = useCallback(async () => {
    try {
      const data = await apiRequest<MeResponse>('/api/me');
      setMe(data);
      setAuthError(null);
    } catch (err: any) {
      setAuthError(err?.message || 'Unable to verify session');
      setMe(null);
    }
  }, []);

  useEffect(() => {
    const unsub = onIdTokenChanged(auth, async (user) => {
      userRef.current = user;
      setFirebaseUser(user);
      if (user) {
        try {
          tokenRef.current = await user.getIdToken();
          await fetchMe();
        } catch (err: any) {
          setAuthError(err?.message || 'Authentication failed');
          setMe(null);
        }
      } else {
        tokenRef.current = null;
        setMe(null);
        setPreviewState({ role: '', entityId: null });
      }
      setLoading(false);
    });
    return () => unsub();
  }, [fetchMe]);

  const setPreview = useCallback(
    (next: PreviewContext) => {
      previewRef.current = next;
      setPreviewState(next);
      if (userRef.current) {
        fetchMe();
      }
    },
    [fetchMe]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') return;
      setAuthError(err?.message || 'Google sign-in failed');
    }
  }, []);

  const logout = useCallback(async () => {
    setPreviewState({ role: '', entityId: null });
    tokenRef.current = null;
    setMe(null);
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        me,
        loading,
        authError,
        preview,
        setPreview,
        signInWithGoogle,
        logout,
        refreshMe: fetchMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

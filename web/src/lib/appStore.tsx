'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import en from '../../messages/en.json';
import bn from '../../messages/bn.json';
import { type ReportStatus, type UrgencyLevel } from './caseLifecycle';
import { formatLocationPath } from './locationsData';

export type Locale = 'en' | 'bn';
export type UserRole =
  | 'victim'
  | 'evidence_reviewer'
  | 'urgency_reviewer'
  | 'case_officer'
  | 'system_admin';

export type AccountStatus =
  | 'active'
  | 'warned'
  | 'suspended'
  | 'pending_block_review'
  | 'blocked';

export interface UserAccount {
  user_id: string;
  username: string;
  passwordHash?: string;
  display_name: string;
  pseudonym_id: string;
  role: UserRole;
  status: AccountStatus;
  strike_count: number;
  created_at: string;
  mfa_email_masked?: string;
  mfa_configured?: boolean;
}

export interface EvidenceFile {
  evidence_id: string;
  file_name?: string;
  file_type: 'photo' | 'audio' | 'video' | 'document';
  storage_path: string;
  sha256: string;
  verification_note: string;
  uploaded_at: string;
}

export interface EvidenceReview {
  review_id: string;
  report_id: string;
  reviewer_id: string;
  reviewer_label: string;
  decision: 'pending' | 'valid' | 'rejected';
  rejection_category: string | null;
  reason: string | null;
  reviewed_at: string | null;
}

export interface UrgencyAssessment {
  level: UrgencyLevel;
  score: number;
  due_at: string;
  note: string | null;
  reviewer_id: string;
  updated_at: string;
}

export interface CaseUpdate {
  update_id: string;
  officer_id: string;
  stage: string;
  expected_days: number;
  details: string;
  created_at: string;
}

export interface CaseMessage {
  message_id: string;
  sender_id: string;
  sender_role: 'victim' | 'case_officer';
  body: string;
  created_at: string;
}

export interface CaseAppeal {
  appeal_id: string;
  reason: string;
  status: 'pending' | 'accepted' | 'rejected';
  created_at: string;
}

export interface ReportRecord {
  report_id: string;
  case_code: string;
  victim_id: string;
  location_id: number;
  chadabazi_type: 'shop' | 'transport' | 'construction' | 'street' | 'other';
  amount_demanded: number;
  incident_date: string;
  description: string;
  accused_description: string | null;
  fast_track: boolean;
  status: ReportStatus;
  created_at: string;
  evidence: EvidenceFile[];
  evidence_reviews: EvidenceReview[];
  urgency_assessment: UrgencyAssessment | null;
  case_updates: CaseUpdate[];
  messages: CaseMessage[];
  appeal: CaseAppeal | null;
}

export interface AuditLogEntry {
  log_id: string;
  actor_id: string;
  actor_label: string;
  action: string;
  entity: string;
  entity_id: string;
  created_at: string;
}

const LOCALE_KEY = 'chadabazi_locale_v1';

export function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case 'victim':
      return '/allegations';
    case 'evidence_reviewer':
      return '/staff/evidence';
    case 'urgency_reviewer':
      return '/staff/urgency';
    case 'case_officer':
      return '/staff/case-officer';
    case 'system_admin':
      return '/staff/admin';
  }
}

interface AppContextValue {
  ready: boolean;
  locale: Locale;
  t: typeof en;
  toggleLocale: () => void;
  currentUser: UserAccount | null;
  users: UserAccount[];
  reports: ReportRecord[];
  auditLogs: AuditLogEntry[];
  formatLocation: (locationId: number) => string;
  refreshData: () => Promise<void>;
  signInWithCredentials: (
    username: string,
    password: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    redirect?: string;
    mfaRequired?: boolean;
    mfaEnrollmentRequired?: boolean;
    emailHint?: string;
  }>;
  enrollStaffMfa: (
    email: string
  ) => Promise<{ ok: boolean; error?: string; emailHint?: string }>;
  verifyStaffMfa: (
    code: string
  ) => Promise<{ ok: boolean; error?: string; redirect?: string }>;
  requestEmailOtp: (email: string) => Promise<{ ok: boolean; error?: string }>;
  verifyEmailOtp: (email: string, code: string) => Promise<{
    ok: boolean;
    error?: string;
    redirect?: string;
    needsCredentials?: boolean;
    pendingUserId?: string;
    pseudonymId?: string;
  }>;
  completeVictimCredentials: (
    userId: string,
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; redirect?: string }>;
  signOut: () => Promise<void>;
  quickExit: () => void;
  submitReport: (input: {
    location_id: number;
    chadabazi_type: ReportRecord['chadabazi_type'];
    amount_demanded: number;
    incident_date: string;
    description: string;
    accused_description: string;
    fast_track: boolean;
    files: File[];
  }) => Promise<{ ok: boolean; error?: string; caseCode?: string }>;
  submitAppeal: (reportId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  sendMessage: (reportId: string, body: string) => Promise<{ ok: boolean; error?: string }>;
  submitEvidenceReview: (input: {
    reportId: string;
    decision: 'valid' | 'rejected';
    rejectionCategory: string | null;
    reason: string | null;
  }) => Promise<{ ok: boolean; error?: string }>;
  saveUrgencyAssessment: (input: {
    reportId: string;
    level: UrgencyLevel;
    score: number;
    note: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  publishPoliceUpdate: (input: {
    reportId: string;
    stage: string;
    expectedDays: number;
    nextStatus: 'Forwarded to police' | 'Under investigation' | 'Closed';
    details: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  resolveAppeal: (
    reportId: string,
    decision: 'accepted' | 'rejected'
  ) => Promise<{ ok: boolean; error?: string }>;
  blockUser: (targetUserId: string) => Promise<{ ok: boolean; error?: string }>;
  createStaffAccount: (input: {
    displayName: string;
    username: string;
    email: string;
    password: string;
    role: Exclude<UserRole, 'victim'>;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateStaffRole: (targetUserId: string, newRole: Exclude<UserRole, 'victim'>) => Promise<void>;
  updateStaffEmail: (
    targetUserId: string,
    email: string
  ) => Promise<{ ok: boolean; error?: string }>;
  verifyAdminPassword: (password: string) => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [locale, setLocale] = useState<Locale>('en');
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const refreshData = useCallback(async () => {
    try {
      const res = await fetch('/api/data', { cache: 'no-store' });
      const data = await res.json();
      if (data.ok) {
        setCurrentUser(data.currentUser ?? null);
        setUsers(data.users ?? []);
        setReports(data.reports ?? []);
        setAuditLogs(data.auditLogs ?? []);
      }
    } catch {
      // ignore network error on initial load
    }
  }, []);

  useEffect(() => {
    try {
      const savedLocale = localStorage.getItem(LOCALE_KEY);
      if (savedLocale === 'bn' || savedLocale === 'en') {
        setLocale(savedLocale);
      }
    } catch {
      // ignore
    }
    refreshData().finally(() => setReady(true));
  }, [refreshData]);

  const t = locale === 'bn' ? bn : en;

  const toggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next = prev === 'en' ? 'bn' : 'en';
      try {
        localStorage.setItem(LOCALE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const formatLocation = useCallback(
    (locationId: number) => formatLocationPath(locationId, locale),
    [locale]
  );

  const postAction = useCallback(
    async (payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as { ok: boolean; error?: string };
        if (data.ok) {
          await refreshData();
        }
        return data;
      } catch {
        return { ok: false, error: 'Network error.' };
      }
    },
    [refreshData]
  );

  const signInWithCredentials = useCallback(
    async (username: string, password: string) => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
          user?: UserAccount;
          mfaRequired?: boolean;
          mfaEnrollmentRequired?: boolean;
          emailHint?: string;
        };
        if (!data.ok) {
          return { ok: false, error: data.error || t.auth.invalidCredentials };
        }
        if (data.mfaEnrollmentRequired) {
          return { ok: true, mfaEnrollmentRequired: true };
        }
        if (data.mfaRequired) {
          return { ok: true, mfaRequired: true, emailHint: data.emailHint };
        }
        if (!data.user) {
          return { ok: false, error: data.error || t.auth.invalidCredentials };
        }
        await refreshData();
        return { ok: true, redirect: getHomePathForRole(data.user.role) };
      } catch {
        return { ok: false, error: 'Network error while signing in.' };
      }
    },
    [refreshData, t.auth.invalidCredentials]
  );

  const enrollStaffMfa = useCallback(async (email: string) => {
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      return (await res.json()) as { ok: boolean; error?: string; emailHint?: string };
    } catch {
      return { ok: false, error: 'Network error while setting up verification.' };
    }
  }, []);

  const verifyStaffMfa = useCallback(
    async (code: string) => {
      try {
        const res = await fetch('/api/auth/verify-2fa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
          user?: UserAccount;
        };
        if (!data.ok || !data.user) {
          return { ok: false, error: data.error || t.auth.wrongOtpError };
        }
        await refreshData();
        return { ok: true, redirect: getHomePathForRole(data.user.role) };
      } catch {
        return { ok: false, error: 'Network error while verifying the code.' };
      }
    },
    [refreshData, t.auth.wrongOtpError]
  );

  const requestEmailOtp = useCallback(async (email: string) => {
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      return (await res.json()) as { ok: boolean; error?: string };
    } catch {
      return { ok: false, error: 'Network error while requesting verification code.' };
    }
  }, []);

  const verifyEmailOtp = useCallback(
    async (email: string, code: string) => {
      try {
        const res = await fetch('/api/auth/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, code }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
          needsCredentials?: boolean;
          user?: UserAccount;
        };

        if (!data.ok || !data.user) {
          return { ok: false, error: data.error || t.auth.wrongOtpError };
        }

        if (data.needsCredentials) {
          return {
            ok: true,
            needsCredentials: true,
            pendingUserId: data.user.user_id,
            pseudonymId: data.user.pseudonym_id,
          };
        }

        await refreshData();
        return { ok: true, redirect: getHomePathForRole(data.user.role) };
      } catch {
        return { ok: false, error: 'Network error while verifying code.' };
      }
    },
    [refreshData, t.auth.wrongOtpError]
  );

  const completeVictimCredentials = useCallback(
    async (userId: string, username: string, password: string) => {
      try {
        const res = await fetch('/api/auth/setup-credentials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, username, password }),
        });
        const data = (await res.json()) as { ok: boolean; error?: string };
        if (!data.ok) {
          return { ok: false, error: data.error || 'Could not save credentials.' };
        }
        await refreshData();
        return { ok: true, redirect: '/allegations' };
      } catch {
        return { ok: false, error: 'Network error while saving credentials.' };
      }
    },
    [refreshData]
  );

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setCurrentUser(null);
    setUsers([]);
    setReports([]);
    setAuditLogs([]);
  }, []);

  // Safety feature: clear the app session and immediately replace the current
  // history entry with a neutral site. No report/user data goes in the URL.
  const quickExit = useCallback(() => {
    fetch('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => {});
    setCurrentUser(null);
    setUsers([]);
    setReports([]);
    setAuditLogs([]);
    window.location.replace('https://www.google.com');
  }, []);

  const submitReport: AppContextValue['submitReport'] = useCallback(
    async (input) => {
      try {
        const formData = new FormData();
        formData.append('location_id', String(input.location_id));
        formData.append('chadabazi_type', input.chadabazi_type);
        formData.append('amount_demanded', String(input.amount_demanded));
        formData.append('incident_date', input.incident_date);
        formData.append('description', input.description);
        formData.append('accused_description', input.accused_description);
        formData.append('fast_track', String(input.fast_track));
        for (const f of input.files) {
          formData.append('files', f);
        }

        const res = await fetch('/api/reports', {
          method: 'POST',
          body: formData,
        });
        const data = (await res.json()) as { ok: boolean; error?: string; caseCode?: string };
        if (data.ok) {
          await refreshData();
        }
        return data;
      } catch {
        return { ok: false, error: 'Network error while submitting report.' };
      }
    },
    [refreshData]
  );

  const submitAppeal = useCallback(
    (reportId: string, reason: string) =>
      postAction({ type: 'appeal', reportId, reason }),
    [postAction]
  );

  const sendMessage = useCallback(
    (reportId: string, body: string) =>
      postAction({ type: 'message', reportId, body }),
    [postAction]
  );

  const submitEvidenceReview: AppContextValue['submitEvidenceReview'] = useCallback(
    (input) => postAction({ type: 'evidence_review', ...input }),
    [postAction]
  );

  const saveUrgencyAssessment: AppContextValue['saveUrgencyAssessment'] = useCallback(
    (input) => postAction({ type: 'urgency', ...input }),
    [postAction]
  );

  const publishPoliceUpdate: AppContextValue['publishPoliceUpdate'] = useCallback(
    (input) => postAction({ type: 'police_update', ...input }),
    [postAction]
  );

  const resolveAppeal = useCallback(
    (reportId: string, decision: 'accepted' | 'rejected') =>
      postAction({ type: 'resolve_appeal', reportId, decision }),
    [postAction]
  );

  const blockUser = useCallback(
    (targetUserId: string) => postAction({ type: 'block_user', targetUserId }),
    [postAction]
  );

  const createStaffAccount: AppContextValue['createStaffAccount'] = useCallback(
    (input) => postAction({ type: 'create_staff', ...input }),
    [postAction]
  );

  const updateStaffRole = useCallback(
    async (targetUserId: string, newRole: Exclude<UserRole, 'victim'>) => {
      await postAction({ type: 'update_role', targetUserId, newRole });
    },
    [postAction]
  );

  const updateStaffEmail = useCallback(
    (targetUserId: string, email: string) =>
      postAction({ type: 'update_staff_email', targetUserId, email }),
    [postAction]
  );

  const verifyAdminPassword = useCallback(async (password: string) => {
    try {
      const res = await fetch('/api/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'verify_admin_password', password }),
      });
      const data = (await res.json()) as { ok: boolean };
      return Boolean(data.ok);
    } catch {
      return false;
    }
  }, []);

  return (
    <AppContext.Provider
      value={{
        ready,
        locale,
        t,
        toggleLocale,
        currentUser,
        users,
        reports,
        auditLogs,
        formatLocation,
        refreshData,
        signInWithCredentials,
        enrollStaffMfa,
        verifyStaffMfa,
        requestEmailOtp,
        verifyEmailOtp,
        completeVictimCredentials,
        signOut,
        quickExit,
        submitReport,
        submitAppeal,
        sendMessage,
        submitEvidenceReview,
        saveUrgencyAssessment,
        publishPoliceUpdate,
        resolveAppeal,
        blockUser,
        createStaffAccount,
        updateStaffRole,
        updateStaffEmail,
        verifyAdminPassword,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

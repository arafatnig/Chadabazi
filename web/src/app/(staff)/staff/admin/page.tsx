'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp, type UserRole } from '../../../../lib/appStore';
import AppHeader from '../../../../components/AppHeader';
import { StatusPill } from '../../../../components/StatusBadges';
import { CloseIcon, EyeIcon, EyeOffIcon, LockIcon } from '../../../../components/Icons';

type AdminTab = 'staff' | 'appeals' | 'abuse' | 'audit';

export default function SystemAdminPage() {
  const router = useRouter();
  const {
    ready,
    currentUser,
    users,
    reports,
    auditLogs,
    t,
    createStaffAccount,
    updateStaffRole,
    updateStaffEmail,
    resolveAppeal,
    blockUser,
    verifyAdminPassword,
  } = useApp();

  const [tab, setTab] = useState<AdminTab>('staff');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // New Staff Provisioning State (with Admin-configurable Username & Password)
  const [displayName, setDisplayName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<Exclude<UserRole, 'victim'>>('evidence_reviewer');

  // Password-Gated Reveal Modal State
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [pendingRevealUserId, setPendingRevealUserId] = useState<string | null>(null);
  const [adminPassInput, setAdminPassInput] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminPassError, setAdminPassError] = useState<string | null>(null);

  // Update staff 2FA email modal state
  const [pendingEmailUserId, setPendingEmailUserId] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailSaving, setEmailSaving] = useState(false);

  useEffect(() => {
    if (!ready) return;
    if (!currentUser) {
      router.replace('/');
    } else if (currentUser.role !== 'system_admin') {
      router.replace(getHomePathForRole(currentUser.role));
    }
  }, [ready, currentUser, router]);

  const staffList = useMemo(
    () => users.filter((u) => u.role !== 'victim'),
    [users]
  );

  const flaggedUsers = useMemo(
    () =>
      users
        .filter(
          (u) =>
            u.strike_count > 0 ||
            u.status === 'pending_block_review' ||
            u.status === 'blocked'
        )
        .sort((a, b) => b.strike_count - a.strike_count),
    [users]
  );

  const pendingAppeals = useMemo(
    () => reports.filter((r) => r.appeal && r.appeal.status === 'pending'),
    [reports]
  );

  if (!ready || !currentUser || currentUser.role !== 'system_admin') {
    return null;
  }

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await createStaffAccount({
      displayName,
      username: newUsername,
      email: newEmail,
      password: newPassword,
      role: newRole,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error || t.staff.usernameTaken });
      return;
    }
    setDisplayName('');
    setNewUsername('');
    setNewEmail('');
    setNewPassword('');
    setNotice({ type: 'ok', text: t.staff.staffCreated });
  };

  const handleEyeClick = (staffUserId: string) => {
    if (revealedIds[staffUserId]) {
      // Mask immediately without prompting
      setRevealedIds((prev) => ({ ...prev, [staffUserId]: false }));
      return;
    }
    // Prompt for Admin password before revealing
    setPendingRevealUserId(staffUserId);
    setAdminPassInput('');
    setAdminPassError(null);
  };

  const handleConfirmReveal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingRevealUserId) return;
    const ok = await verifyAdminPassword(adminPassInput);
    if (!ok) {
      setAdminPassError(t.staff.wrongAdminPassword);
      return;
    }
    setRevealedIds((prev) => ({ ...prev, [pendingRevealUserId]: true }));
    setPendingRevealUserId(null);
    setAdminPassInput('');
    setAdminPassError(null);
  };

  const handleConfirmEmailUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEmailUserId) return;
    setEmailError(null);
    setEmailSaving(true);
    const res = await updateStaffEmail(pendingEmailUserId, emailInput);
    setEmailSaving(false);
    if (!res.ok) {
      setEmailError(res.error || 'Could not update email.');
      return;
    }
    setPendingEmailUserId(null);
    setEmailInput('');
    setEmailError(null);
    setNotice({ type: 'ok', text: t.staff.emailUpdatedMsg });
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <AppHeader onNavigateHome={() => setTab('staff')} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
              {t.staff.adminTitle}
            </h1>
            <p className="mt-1 text-sm text-[#6E6E73]">{t.staff.adminSubtitle}</p>
          </div>

          {/* Segmented Navigation */}
          <div className="inline-flex flex-wrap rounded-full bg-[#E5E5EA]/70 p-1">
            {(
              [
                ['staff', `${t.staff.tabStaff} (${staffList.length})`],
                ['appeals', `${t.staff.tabAppeals} (${pendingAppeals.length})`],
                ['abuse', `${t.staff.tabAbuse} (${flaggedUsers.length})`],
                ['audit', t.staff.tabAudit],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setTab(key);
                  setNotice(null);
                }}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                  tab === key
                    ? 'bg-white text-[#1D1D1F] shadow-sm'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-medium ${
              notice.type === 'err'
                ? 'border-[#FAC5C5] bg-[#FDECEC] text-[#D70015]'
                : 'border-[#B8E6C8] bg-[#E9F9EF] text-[#1D8348]'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* TAB 1: STAFF DIRECTORY (Custom Username + Password-Protected Eye Reveal) */}
        {tab === 'staff' && (
          <div className="space-y-6">
            <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">
                {t.staff.addStaffHeading}
              </h2>
              <form
                onSubmit={handleCreateStaff}
                className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5"
              >
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    {t.staff.staffNameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t.staff.staffNamePlaceholder}
                    className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    {t.staff.staffUsernameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder={t.staff.staffUsernamePlaceholder}
                    className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2 font-mono text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    {t.staff.staffEmailLabel}
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder={t.staff.staffEmailPlaceholder}
                    className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    {t.staff.staffPasswordLabel}
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={t.staff.staffPasswordPlaceholder}
                      className="w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2 pr-10 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label={showNewPassword ? t.staff.hidePassword : t.staff.showPassword}
                      title={showNewPassword ? t.staff.hidePassword : t.staff.showPassword}
                      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[#86868B] hover:text-[#1D1D1F]"
                    >
                      {showNewPassword ? (
                        <EyeOffIcon className="h-4 w-4" />
                      ) : (
                        <EyeIcon className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    {t.staff.staffRoleLabel}
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) =>
                      setNewRole(e.target.value as Exclude<UserRole, 'victim'>)
                    }
                    className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                  >
                    <option value="evidence_reviewer">{t.roles.evidence_reviewer}</option>
                    <option value="urgency_reviewer">{t.roles.urgency_reviewer}</option>
                    <option value="case_officer">{t.roles.case_officer}</option>
                    <option value="system_admin">{t.roles.system_admin}</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#0071E3] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0077ED]"
                  >
                    {t.staff.createStaffBtn}
                  </button>
                </div>
              </form>
            </section>

            <section className="overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white">
              <div className="border-b border-[#F2F2F7] px-6 py-4">
                <h2 className="text-sm font-semibold text-[#1D1D1F]">
                  {t.staff.staffDirectoryHeading}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#F2F2F7] bg-[#F5F5F7]/60 text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                    <tr>
                      <th className="px-5 py-3">{t.staff.colStaffId}</th>
                      <th className="px-5 py-3">{t.staff.colName}</th>
                      <th className="px-5 py-3">{t.staff.colUsername}</th>
                      <th className="px-5 py-3">{t.staff.colMfaEmail}</th>
                      <th className="px-5 py-3">{t.staff.colPassword}</th>
                      <th className="px-5 py-3">{t.staff.colRole}</th>
                      <th className="px-5 py-3">{t.staff.colStatus}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F2F7]">
                    {staffList.map((st) => {
                      const isRevealed = Boolean(revealedIds[st.user_id]);
                      return (
                        <tr key={st.user_id} className="hover:bg-[#F5F5F7]/40">
                          <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#6E6E73]">
                            {st.pseudonym_id}
                          </td>
                          <td className="px-5 py-3.5 text-sm font-medium text-[#1D1D1F]">
                            {st.display_name}
                          </td>
                          <td className="px-5 py-3.5 font-mono text-xs text-[#1D1D1F]">
                            {st.username}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              {st.mfa_configured ? (
                                <span className="text-xs font-medium text-[#1D8348]">
                                  {st.mfa_email_masked || t.staff.mfaConfigured}
                                </span>
                              ) : (
                                <span className="text-xs font-medium text-[#D70015]">
                                  {t.staff.mfaNotSet}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setPendingEmailUserId(st.user_id);
                                  setEmailInput('');
                                  setEmailError(null);
                                }}
                                className="rounded-full border border-[#E5E5EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#6E6E73] transition-colors hover:border-[#0071E3] hover:text-[#0071E3]"
                              >
                                {t.staff.setMfaEmailBtn}
                              </button>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-[#3A3A3C]">
                                {isRevealed ? 'Supabase Auth (Protected)' : '••••••••'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleEyeClick(st.user_id)}
                                title={isRevealed ? t.staff.hidePassword : t.staff.showPassword}
                                className="flex h-7 w-7 items-center justify-center rounded-full border border-[#E5E5EA] bg-white text-[#6E6E73] transition-colors hover:border-[#0071E3] hover:text-[#0071E3]"
                              >
                                {isRevealed ? (
                                  <EyeOffIcon className="h-3.5 w-3.5" />
                                ) : (
                                  <EyeIcon className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <select
                              value={st.role}
                              onChange={(e) =>
                                updateStaffRole(
                                  st.user_id,
                                  e.target.value as Exclude<UserRole, 'victim'>
                                )
                              }
                              className="rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1 text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                            >
                              <option value="evidence_reviewer">
                                {t.roles.evidence_reviewer}
                              </option>
                              <option value="urgency_reviewer">
                                {t.roles.urgency_reviewer}
                              </option>
                              <option value="case_officer">{t.roles.case_officer}</option>
                              <option value="system_admin">{t.roles.system_admin}</option>
                            </select>
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusPill status={st.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: PENDING APPEALS */}
        {tab === 'appeals' && (
          <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
            <h2 className="text-sm font-semibold text-[#1D1D1F]">
              {t.staff.pendingAppealsHeading}
            </h2>
            {pendingAppeals.length === 0 ? (
              <p className="mt-4 text-sm text-[#86868B]">{t.staff.noAppeals}</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {pendingAppeals.map((rep) => (
                  <li
                    key={rep.report_id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5E5EA] bg-[#F5F5F7] p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                        #{rep.case_code}
                      </span>
                      <p className="mt-1 text-sm text-[#1D1D1F]">{rep.appeal?.reason}</p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          resolveAppeal(rep.report_id, 'accepted');
                          setNotice({ type: 'ok', text: t.staff.appealAcceptedMsg });
                        }}
                        className="rounded-xl bg-[#1D8348] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#176B3A]"
                      >
                        {t.staff.acceptAppeal}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          resolveAppeal(rep.report_id, 'rejected');
                          setNotice({ type: 'ok', text: t.staff.appealRejectedMsg });
                        }}
                        className="rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                      >
                        {t.staff.upholdRejection}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* TAB 3: STRIKE & BLOCK REVIEW */}
        {tab === 'abuse' && (
          <section className="overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white">
            <div className="border-b border-[#F2F2F7] px-6 py-4">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">
                {t.staff.abuseQueueHeading}
              </h2>
            </div>
            {flaggedUsers.length === 0 ? (
              <p className="p-6 text-sm text-[#86868B]">{t.staff.noAbuseFlags}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#F2F2F7] bg-[#F5F5F7]/60 text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                    <tr>
                      <th className="px-5 py-3">{t.common.pseudonymLabel}</th>
                      <th className="px-5 py-3">{t.common.strikes}</th>
                      <th className="px-5 py-3">{t.common.status}</th>
                      <th className="px-5 py-3">{t.staff.colAction}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F2F7]">
                    {flaggedUsers.map((u) => (
                      <tr key={u.user_id}>
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#1D1D1F]">
                          {u.pseudonym_id}
                        </td>
                        <td className="px-5 py-3.5 text-sm font-semibold text-[#1D1D1F]">
                          {u.strike_count} / 3
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusPill status={u.status} />
                        </td>
                        <td className="px-5 py-3.5">
                          {u.status !== 'blocked' && u.strike_count >= 3 ? (
                            <button
                              type="button"
                              onClick={() => {
                                blockUser(u.user_id);
                                setNotice({ type: 'ok', text: t.staff.userBlockedMsg });
                              }}
                              className="rounded-xl bg-[#D70015] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#B80012]"
                            >
                              {t.staff.confirmBlock}
                            </button>
                          ) : (
                            <span className="text-xs text-[#86868B]">{t.staff.noActionNeeded}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 4: IMMUTABLE AUDIT LOGS */}
        {tab === 'audit' && (
          <section className="overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white">
            <div className="border-b border-[#F2F2F7] px-6 py-4">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">
                {t.staff.auditLogsHeading}
              </h2>
            </div>
            <div className="max-h-[460px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#F2F2F7] bg-[#F5F5F7] text-[11px] font-semibold uppercase tracking-wider text-[#86868B]">
                  <tr>
                    <th className="px-5 py-3">{t.staff.colTime}</th>
                    <th className="px-5 py-3">{t.staff.colActor}</th>
                    <th className="px-5 py-3">{t.staff.colAction}</th>
                    <th className="px-5 py-3">{t.staff.colEntity}</th>
                    <th className="px-5 py-3">{t.staff.colTarget}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F2F7] font-mono">
                  {auditLogs.map((log) => (
                    <tr key={log.log_id} className="hover:bg-[#F5F5F7]/40">
                      <td className="px-5 py-3 text-[#6E6E73]">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 font-semibold text-[#1D1D1F]">
                        {log.actor_label}
                      </td>
                      <td className="px-5 py-3 text-[#0071E3]">{log.action}</td>
                      <td className="px-5 py-3 text-[#48484A]">{log.entity}</td>
                      <td className="px-5 py-3 text-[#6E6E73]">{log.entity_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* Admin Password Verification Modal (Triggered on Staff Eye Button Click) */}
      {pendingRevealUserId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-sm"
            onClick={() => setPendingRevealUserId(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#E5E5EA] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#F2F2F7] text-[#1D1D1F]">
                  <LockIcon className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-[#1D1D1F]">
                    {t.staff.revealPasswordTitle}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingRevealUserId(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#86868B] hover:bg-[#F5F5F7]"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#6E6E73]">
              {t.staff.revealPasswordDesc}
            </p>

            {adminPassError && (
              <div className="mt-3 rounded-xl border border-[#FAC5C5] bg-[#FDECEC] px-3 py-2 text-xs font-medium text-[#D70015]">
                {adminPassError}
              </div>
            )}

            <form onSubmit={handleConfirmReveal} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.staff.adminPasswordInput}
                </label>
                <div className="relative mt-1.5">
                  <input
                    type={showAdminPass ? 'text' : 'password'}
                    required
                    autoFocus
                    value={adminPassInput}
                    onChange={(e) => setAdminPassInput(e.target.value)}
                    className="w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 pr-11 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPass((v) => !v)}
                    aria-label={showAdminPass ? t.staff.hidePassword : t.staff.showPassword}
                    title={showAdminPass ? t.staff.hidePassword : t.staff.showPassword}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#86868B] hover:text-[#1D1D1F]"
                  >
                    {showAdminPass ? (
                      <EyeOffIcon className="h-4 w-4" />
                    ) : (
                      <EyeIcon className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRevealUserId(null)}
                  className="rounded-xl border border-[#D2D2D7] bg-white px-4 py-2 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED]"
                >
                  {t.staff.revealBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Staff 2FA Email Modal */}
      {pendingEmailUserId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-sm"
            onClick={() => setPendingEmailUserId(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#E5E5EA] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#F2F2F7] text-[#1D1D1F]">
                  <LockIcon className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-semibold text-[#1D1D1F]">
                  {t.staff.updateMfaEmailTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingEmailUserId(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#86868B] hover:bg-[#F5F5F7]"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#6E6E73]">
              {t.staff.updateMfaEmailDesc}
            </p>

            {emailError && (
              <div className="mt-3 rounded-xl border border-[#FAC5C5] bg-[#FDECEC] px-3 py-2 text-xs font-medium text-[#D70015]">
                {emailError}
              </div>
            )}

            <form onSubmit={handleConfirmEmailUpdate} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.staff.staffEmailLabel}
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder={t.staff.staffEmailPlaceholder}
                  className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingEmailUserId(null)}
                  className="rounded-xl border border-[#D2D2D7] bg-white px-4 py-2 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={emailSaving}
                  className="rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED] disabled:opacity-50"
                >
                  {emailSaving ? t.common.loading : t.staff.setMfaEmailBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

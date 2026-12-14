'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp } from '../lib/appStore';
import AppHeader from './AppHeader';
import { EyeIcon, EyeOffIcon } from './Icons';

type MfaState =
  | { stage: 'code'; emailHint: string }
  | { stage: 'enroll-email' }
  | { stage: 'enroll-code'; email: string; emailHint: string }
  | null;

export default function SignInView() {
  const router = useRouter();
  const {
    ready,
    currentUser,
    t,
    signInWithCredentials,
    enrollStaffMfa,
    verifyStaffMfa,
    requestEmailOtp,
    verifyEmailOtp,
    completeVictimCredentials,
  } = useApp();

  const [tab, setTab] = useState<'credentials' | 'otp'>('credentials');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [otpStep, setOtpStep] = useState<'email' | 'code' | 'setup'>('email');
  const [otpCode, setOtpCode] = useState('');
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [pendingPseudonym, setPendingPseudonym] = useState<string | null>(null);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);

  // Staff second factor (email OTP)
  const [mfa, setMfa] = useState<MfaState>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaEmail, setMfaEmail] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);

  useEffect(() => {
    if (ready && currentUser) {
      router.replace(getHomePathForRole(currentUser.role));
    }
  }, [ready, currentUser, router]);

  const handleCredentialSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const res = await signInWithCredentials(username, password);
    if (!res.ok) {
      setError(res.error || t.auth.invalidCredentials);
      return;
    }
    if (res.mfaEnrollmentRequired) {
      setMfa({ stage: 'enroll-email' });
      setMfaCode('');
      setMfaEmail('');
      return;
    }
    if (res.mfaRequired) {
      setMfa({ stage: 'code', emailHint: res.emailHint ?? '' });
      setMfaCode('');
      setInfo(t.auth.mfaSentMessage);
      return;
    }
    if (res.redirect) router.push(res.redirect);
  };

  const resetMfa = () => {
    setMfa(null);
    setMfaCode('');
    setMfaEmail('');
    setError(null);
    setInfo(null);
  };

  const handleMfaEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setMfaLoading(true);
    const res = await enrollStaffMfa(mfaEmail);
    setMfaLoading(false);
    if (!res.ok) {
      setError(res.error || 'Unable to set up two-factor verification.');
      return;
    }
    const hint = res.emailHint || mfaEmail;
    setMfa({ stage: 'enroll-code', email: mfaEmail, emailHint: hint });
    setMfaCode('');
    setInfo(t.auth.mfaEnrollSentMessage.replace('{email}', hint));
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setMfaLoading(true);
    const res = await verifyStaffMfa(mfaCode);
    setMfaLoading(false);
    if (!res.ok) {
      setError(res.error || t.auth.wrongOtpError);
      return;
    }
    if (res.redirect) router.push(res.redirect);
  };

  const handleMfaResend = async () => {
    if (!mfa) return;
    setError(null);
    setInfo(null);
    setMfaLoading(true);
    if (mfa.stage === 'code') {
      const res = await signInWithCredentials(username, password);
      setMfaLoading(false);
      if (!res.ok || res.mfaRequired === undefined) {
        setError(res.error || t.auth.invalidCredentials);
        return;
      }
      setInfo(t.auth.mfaSentMessage);
      return;
    }
    if (mfa.stage === 'enroll-code') {
      const res = await enrollStaffMfa(mfa.email);
      setMfaLoading(false);
      if (!res.ok) {
        setError(res.error || 'Unable to send a verification code.');
        return;
      }
      setInfo(t.auth.mfaEnrollSentMessage.replace('{email}', res.emailHint || mfa.emailHint));
      return;
    }
    setMfaLoading(false);
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setOtpLoading(true);
    const res = await requestEmailOtp(email);
    setOtpLoading(false);
    if (!res.ok) {
      setError(res.error || t.auth.disposableError);
      return;
    }
    setOtpStep('code');
    setInfo(t.auth.otpSentMessage);
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setOtpLoading(true);
    const res = await verifyEmailOtp(email, otpCode);
    setOtpLoading(false);
    if (!res.ok) {
      setError(res.error || t.auth.wrongOtpError);
      return;
    }
    if (res.needsCredentials && res.pendingUserId) {
      setPendingUserId(res.pendingUserId);
      setPendingPseudonym(res.pseudonymId ?? null);
      setOtpStep('setup');
      return;
    }
    if (res.redirect) router.push(res.redirect);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!pendingUserId) return;
    if (newPassword !== confirmPassword) {
      setError(t.auth.passwordMismatch);
      return;
    }
    setOtpLoading(true);
    const res = await completeVictimCredentials(pendingUserId, newUsername, newPassword);
    setOtpLoading(false);
    if (!res.ok) {
      setError(res.error || 'Could not save credentials.');
      return;
    }
    if (res.redirect) router.push(res.redirect);
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <AppHeader />

      <main className="mx-auto flex max-w-md flex-col px-4 py-12 sm:py-16">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white shadow-sm">
            <img src="/logo.jpg" alt="Chadabazi" className="h-12 w-12 object-contain" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
            {t.auth.welcomeTitle}
          </h1>
          <p className="mt-1.5 text-sm text-[#6E6E73]">{t.auth.welcomeSubtitle}</p>
        </div>

        <div className="rounded-3xl border border-[#E5E5EA] bg-white p-6 shadow-sm sm:p-7">
          {/* Segmented Mode Control */}
          <div className="mb-6 grid grid-cols-2 rounded-full bg-[#F2F2F7] p-1">
            <button
              type="button"
              onClick={() => {
                setTab('credentials');
                setError(null);
                setInfo(null);
              }}
              className={`rounded-full py-1.5 text-xs font-medium transition-all ${
                tab === 'credentials'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {t.auth.quickLoginTab}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('otp');
                setError(null);
                setInfo(null);
              }}
              className={`rounded-full py-1.5 text-xs font-medium transition-all ${
                tab === 'otp'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {t.auth.otpTab}
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-2xl border border-[#FAC5C5] bg-[#FDECEC] px-3.5 py-2.5 text-xs font-medium text-[#D70015]">
              {error}
            </div>
          )}

          {info && (
            <div className="mb-4 rounded-2xl border border-[#BFE0FF] bg-[#EBF4FF] px-3.5 py-2.5 text-xs font-medium text-[#0071E3]">
              {info}
            </div>
          )}

          {tab === 'credentials' ? (
            mfa ? (
              mfa.stage === 'enroll-email' ? (
                <form onSubmit={handleMfaEnroll} className="space-y-4">
                  <div className="rounded-2xl border border-[#BFE0FF] bg-[#EBF4FF] p-3.5 text-xs text-[#0057B8]">
                    <p className="font-semibold">{t.auth.mfaEnrollTitle}</p>
                    <p className="mt-1 leading-relaxed">{t.auth.mfaEnrollSubtitle}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6E6E73]">
                      {t.auth.mfaEmailLabel}
                    </label>
                    <input
                      type="email"
                      required
                      value={mfaEmail}
                      onChange={(e) => setMfaEmail(e.target.value)}
                      placeholder={t.auth.mfaEmailPlaceholder}
                      autoComplete="email"
                      className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={mfaLoading}
                    className="w-full rounded-xl bg-[#0071E3] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0077ED] disabled:opacity-50"
                  >
                    {mfaLoading ? t.common.loading : t.auth.mfaSendCode}
                  </button>
                  <button
                    type="button"
                    onClick={resetMfa}
                    className="w-full text-center text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
                  >
                    {t.auth.mfaBack}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleMfaVerify} className="space-y-4">
                  <div className="rounded-2xl border border-[#D5F5E3] bg-[#EAF8EE] p-3.5 text-xs text-[#1D8348]">
                    <p className="font-semibold">{t.auth.mfaTitle}</p>
                    <p className="mt-1 leading-relaxed">
                      {t.auth.mfaSubtitle.replace('{email}', mfa.emailHint)}
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6E6E73]">
                      {t.auth.mfaCodeLabel}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                      className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 font-mono text-lg tracking-widest text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                    />
                    <p className="mt-1.5 text-[11px] text-[#86868B]">{t.auth.otpHint}</p>
                  </div>
                  <button
                    type="submit"
                    disabled={mfaLoading}
                    className="w-full rounded-xl bg-[#1D8348] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#176B3A] disabled:opacity-50"
                  >
                    {mfaLoading ? t.common.loading : t.auth.mfaVerify}
                  </button>
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={handleMfaResend}
                      disabled={mfaLoading}
                      className="font-medium text-[#0071E3] hover:underline disabled:opacity-50"
                    >
                      {t.auth.mfaResend}
                    </button>
                    <button
                      type="button"
                      onClick={resetMfa}
                      className="font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
                    >
                      {t.auth.mfaBack}
                    </button>
                  </div>
                </form>
              )
            ) : (
              <form onSubmit={handleCredentialSignIn} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    {t.auth.usernameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t.auth.usernamePlaceholder}
                    autoComplete="username"
                    className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6E6E73]">
                    {t.auth.passwordLabel}
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.auth.passwordPlaceholder}
                      autoComplete="current-password"
                      className="w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 pr-11 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                      title={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#86868B] hover:text-[#1D1D1F]"
                    >
                      {showPassword ? (
                        <EyeOffIcon className="h-4 w-4" />
                      ) : (
                        <EyeIcon className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="mt-2 w-full rounded-xl bg-[#0071E3] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0077ED]"
                >
                  {t.auth.signInButton}
                </button>
              </form>
            )
          ) : otpStep === 'email' ? (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.auth.emailLabel}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.auth.emailPlaceholder}
                  className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={otpLoading}
                className="w-full rounded-xl bg-[#0071E3] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0077ED] disabled:opacity-50"
              >
                {otpLoading ? t.common.loading : t.auth.sendOtp}
              </button>
            </form>
          ) : otpStep === 'code' ? (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.auth.otpLabel}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 font-mono text-lg tracking-widest text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[#86868B]">{t.auth.otpHint}</p>
              </div>

              <button
                type="submit"
                disabled={otpLoading}
                className="w-full rounded-xl bg-[#1D8348] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#176B3A] disabled:opacity-50"
              >
                {otpLoading ? t.common.loading : t.auth.verifyOtp}
              </button>

              <button
                type="button"
                onClick={() => {
                  setOtpStep('email');
                  setOtpCode('');
                  setError(null);
                  setInfo(null);
                }}
                className="w-full text-center text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                {t.common.cancel}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSaveCredentials} className="space-y-4">
              <div className="rounded-2xl border border-[#D5F5E3] bg-[#EAF8EE] p-3.5 text-xs text-[#1D8348]">
                <p className="font-semibold">{t.auth.setupTitle}</p>
                <p className="mt-1 leading-relaxed">{t.auth.setupSubtitle}</p>
                {pendingPseudonym && (
                  <p className="mt-2 font-mono text-[11px] font-semibold">
                    {t.common.pseudonymLabel}: {pendingPseudonym}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.auth.newUsernameLabel}
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  pattern="[a-zA-Z0-9_]+"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder={t.auth.newUsernamePlaceholder}
                  autoComplete="username"
                  className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.auth.newPasswordLabel}
                </label>
                <div className="relative mt-1.5">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t.auth.passwordPlaceholder}
                    autoComplete="new-password"
                    className="w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 pr-11 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? t.auth.hidePassword : t.auth.showPassword}
                    title={showNewPassword ? t.auth.hidePassword : t.auth.showPassword}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#86868B] hover:text-[#1D1D1F]"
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
                  {t.auth.confirmPasswordLabel}
                </label>
                <div className="relative mt-1.5">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t.auth.passwordPlaceholder}
                    autoComplete="new-password"
                    className="w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 pr-11 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? t.auth.hidePassword : t.auth.showPassword}
                    title={showConfirmPassword ? t.auth.hidePassword : t.auth.showPassword}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#86868B] hover:text-[#1D1D1F]"
                  >
                    {showConfirmPassword ? (
                      <EyeOffIcon className="h-4 w-4" />
                    ) : (
                      <EyeIcon className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={otpLoading}
                className="w-full rounded-xl bg-[#0071E3] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0077ED] disabled:opacity-50"
              >
                {otpLoading ? t.common.loading : t.auth.saveCredentials}
              </button>
            </form>
          )}
        </div>

      </main>
    </div>
  );
}

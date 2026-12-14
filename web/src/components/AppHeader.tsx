'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp } from '../lib/appStore';
import {
  CloseIcon,
  HomeIcon,
  LogOutIcon,
  MoreVerticalIcon,
  PlusIcon,
  UserIcon,
} from './Icons';
import { StatusPill } from './StatusBadges';

interface AppHeaderProps {
  onNavigateHome?: () => void;
}

export default function AppHeader({ onNavigateHome }: AppHeaderProps) {
  const router = useRouter();
  const { currentUser, t, toggleLocale, signOut, quickExit, reports } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const homePath = currentUser ? getHomePathForRole(currentUser.role) : '/';

  const handleBrandClick = () => {
    setDrawerOpen(false);
    if (onNavigateHome) {
      onNavigateHome();
    }
    router.push(homePath);
  };

  const handleSignOut = () => {
    setDrawerOpen(false);
    signOut();
    router.push('/');
  };

  const victimReportCount = currentUser
    ? reports.filter((r) => r.victim_id === currentUser.user_id).length
    : 0;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#E5E5EA] bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          {/* Brand Logo: Clicking returns to Home Dashboard (never signs out) */}
          <button
            type="button"
            onClick={handleBrandClick}
            className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-80"
          >
            <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-[10px] border border-[#E5E5EA] bg-white">
              <img src="/logo.jpg" alt="Chadabazi" className="h-7 w-7 object-contain" />
            </span>
            <span className="text-[17px] font-semibold tracking-tight text-[#1D1D1F]">
              {t.common.appName}
            </span>
          </button>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {/* Safety: one click leaves the app and replaces browser history. */}
            <button
              type="button"
              onClick={quickExit}
              aria-label={t.common.quickExit}
              title={t.common.quickExit}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#FAC5C5] bg-white px-3 py-1.5 text-xs font-semibold text-[#D70015] transition-colors hover:bg-[#FDECEC]"
            >
              <LogOutIcon className="h-3.5 w-3.5" />
              <span>{t.common.quickExit}</span>
            </button>

            {currentUser?.role === 'victim' && (
              <Link
                href="/report"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0071E3] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0077ED]"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>{t.reportForm.title}</span>
              </Link>
            )}

            <button
              type="button"
              onClick={toggleLocale}
              className="rounded-full border border-[#E5E5EA] bg-white px-3 py-1.5 text-xs font-medium text-[#1D1D1F] transition-colors hover:bg-[#F5F5F7]"
            >
              {t.common.languageToggle}
            </button>

            {currentUser && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label={t.common.menu}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E5E5EA] bg-white text-[#1D1D1F] transition-colors hover:bg-[#F5F5F7]"
              >
                <MoreVerticalIcon className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Three-Dot (⋮) Profile Sidebar Drawer */}
      {drawerOpen && currentUser && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/25 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-xs flex-col justify-between border-l border-[#E5E5EA] bg-white p-6 shadow-2xl">
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-[#F2F2F7] pb-4">
                <div className="flex items-center gap-2">
                  <UserIcon className="h-4 w-4 text-[#86868B]" />
                  <span className="text-sm font-semibold text-[#1D1D1F]">{t.common.profile}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t.common.close}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#86868B] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>

              {/* Logged-in User Profile Card (Strictly scoped to active role only) */}
              <div className="rounded-2xl border border-[#E5E5EA] bg-[#F5F5F7] p-4 space-y-3">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#86868B]">
                    {currentUser.role === 'victim' ? t.common.pseudonymLabel : t.common.role}
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-[#1D1D1F]">
                    {currentUser.role === 'victim'
                      ? currentUser.pseudonym_id
                      : currentUser.display_name}
                  </p>
                  {currentUser.role !== 'victim' && (
                    <p className="mt-0.5 text-xs text-[#6E6E73]">
                      {(t.roles as Record<string, string>)[currentUser.role]} ·{' '}
                      <span className="font-mono">{currentUser.pseudonym_id}</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-[#E5E5EA] pt-3 text-xs">
                  <span className="text-[#6E6E73]">{t.common.status}</span>
                  <StatusPill status={currentUser.status} />
                </div>

                {currentUser.role === 'victim' && (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6E6E73]">{t.common.reportsFiled}</span>
                      <span className="font-semibold text-[#1D1D1F]">{victimReportCount}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6E6E73]">{t.common.strikes}</span>
                      <span className="font-semibold text-[#1D1D1F]">
                        {currentUser.strike_count} / 3
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Navigation Links */}
              <nav className="space-y-1.5">
                <button
                  type="button"
                  onClick={handleBrandClick}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#1D1D1F] transition-colors hover:bg-[#F5F5F7]"
                >
                  <HomeIcon className="h-4 w-4 text-[#6E6E73]" />
                  <span>{t.common.home}</span>
                </button>

                {currentUser.role === 'victim' && (
                  <Link
                    href="/report"
                    onClick={() => setDrawerOpen(false)}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#1D1D1F] transition-colors hover:bg-[#F5F5F7]"
                  >
                    <PlusIcon className="h-4 w-4 text-[#6E6E73]" />
                    <span>{t.reportForm.title}</span>
                  </Link>
                )}
              </nav>
            </div>

            <div className="border-t border-[#F2F2F7] pt-4">
              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#E5E5EA] bg-white px-4 py-2.5 text-sm font-medium text-[#D70015] transition-colors hover:bg-[#FDECEC]"
              >
                <LogOutIcon className="h-4 w-4" />
                <span>{t.common.logout}</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

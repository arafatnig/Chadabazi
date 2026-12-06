'use client';

import React from 'react';
import { useApp } from '../lib/appStore';
import { BoltIcon } from './Icons';

export function StatusPill({ status }: { status: string }) {
  const { t } = useApp();
  const label = (t.statuses as Record<string, string>)[status] ?? status;

  const styles: Record<string, string> = {
    Submitted: 'bg-[#F2F2F7] text-[#48484A]',
    'Under review': 'bg-[#EBF4FF] text-[#0071E3]',
    Valid: 'bg-[#E9F9EF] text-[#1D8348]',
    Rejected: 'bg-[#FDECEC] text-[#D70015]',
    'Forwarded to police': 'bg-[#EFEAFF] text-[#5856D6]',
    'Under investigation': 'bg-[#FFF4E5] text-[#B25E09]',
    Closed: 'bg-[#E5E5EA] text-[#3A3A3C]',
    active: 'bg-[#E9F9EF] text-[#1D8348]',
    warned: 'bg-[#FFF4E5] text-[#B25E09]',
    suspended: 'bg-[#FFF0E5] text-[#C94A00]',
    pending_block_review: 'bg-[#FDECEC] text-[#D70015]',
    blocked: 'bg-[#1D1D1F] text-white',
    pending: 'bg-[#EBF4FF] text-[#0071E3]',
    accepted: 'bg-[#E9F9EF] text-[#1D8348]',
    valid: 'bg-[#E9F9EF] text-[#1D8348]',
    rejected: 'bg-[#FDECEC] text-[#D70015]',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
        styles[status] || 'bg-[#F2F2F7] text-[#48484A]'
      }`}
    >
      {label}
    </span>
  );
}

export function UrgencyPill({ level }: { level: string | null | undefined }) {
  const { t } = useApp();
  const key = level || 'Unassigned';
  const label = (t.urgencyLevels as Record<string, string>)[key] ?? key;

  const styles: Record<string, string> = {
    Critical: 'bg-[#FDECEC] text-[#D70015] border border-[#FAC5C5]',
    High: 'bg-[#FFF2E5] text-[#C94A00] border border-[#FBD9B8]',
    Medium: 'bg-[#FFF9E5] text-[#9A6700] border border-[#F3E2A9]',
    Low: 'bg-[#F2F2F7] text-[#48484A] border border-[#E5E5EA]',
    Unassigned: 'bg-[#F5F5F7] text-[#86868B] border border-[#E5E5EA]',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
        styles[key] || styles.Unassigned
      }`}
    >
      {label}
    </span>
  );
}

export function FastTrackBadge() {
  const { t } = useApp();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF2E5] px-2.5 py-0.5 text-xs font-semibold text-[#C94A00]">
      <BoltIcon className="h-3 w-3" />
      {t.common.fastTrack}
    </span>
  );
}

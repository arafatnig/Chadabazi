'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp } from '../../../lib/appStore';
import AppHeader from '../../../components/AppHeader';
import { FastTrackBadge, StatusPill, UrgencyPill } from '../../../components/StatusBadges';
import { ChevronLeftIcon, ChevronRightIcon, FileIcon, SearchIcon } from '../../../components/Icons';

const LIFECYCLE_STEPS = [
  'Submitted',
  'Under review',
  'Valid',
  'Forwarded to police',
  'Under investigation',
  'Closed',
] as const;

export default function AllegationsPage() {
  const router = useRouter();
  const { ready, currentUser, reports, t, formatLocation, submitAppeal, sendMessage } = useApp();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'rejected'>('all');
  const [search, setSearch] = useState('');
  const [appealDraft, setAppealDraft] = useState('');
  const [messageDraft, setMessageDraft] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!currentUser) {
      router.replace('/');
    } else if (currentUser.role !== 'victim') {
      router.replace(getHomePathForRole(currentUser.role));
    }
  }, [ready, currentUser, router]);

  const myReports = useMemo(() => {
    if (!currentUser) return [];
    return reports
      .filter((r) => r.victim_id === currentUser.user_id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [reports, currentUser]);

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return myReports.filter((r) => {
      if (filter === 'rejected' && r.status !== 'Rejected') return false;
      if (filter === 'active' && (r.status === 'Rejected' || r.status === 'Closed')) return false;
      if (!q) return true;
      const loc = formatLocation(r.location_id).toLowerCase();
      const typeLabel = (t.reportForm.types as Record<string, string>)[r.chadabazi_type]?.toLowerCase() || '';
      return (
        r.case_code.toLowerCase().includes(q) ||
        loc.includes(q) ||
        typeLabel.includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [myReports, filter, search, formatLocation, t.reportForm.types]);

  const selected = useMemo(
    () => myReports.find((r) => r.report_id === selectedId) ?? null,
    [myReports, selectedId]
  );

  const kpi = useMemo(() => {
    const total = myReports.length;
    const active = myReports.filter((r) => !['Rejected', 'Closed'].includes(r.status)).length;
    const police = myReports.filter((r) =>
      ['Forwarded to police', 'Under investigation', 'Closed'].includes(r.status)
    ).length;
    const rejected = myReports.filter((r) => r.status === 'Rejected').length;
    return { total, active, police, rejected };
  }, [myReports]);

  if (!ready || !currentUser || currentUser.role !== 'victim') {
    return null;
  }

  const daysSince = (iso: string) =>
    Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24)));

  const handleAppealSubmit = async () => {
    if (!selected) return;
    setFeedback(null);
    const res = await submitAppeal(selected.report_id, appealDraft);
    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error || t.allegations.appealMinError });
      return;
    }
    setAppealDraft('');
    setFeedback({ type: 'ok', text: t.allegations.appealSubmitted });
  };

  const handleMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !messageDraft.trim()) return;
    await sendMessage(selected.report_id, messageDraft);
    setMessageDraft('');
  };

  const latestUpdate = selected?.case_updates[0] ?? null;
  const rejectionReview = selected?.evidence_reviews.find((er) => er.decision === 'rejected') ?? null;

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <AppHeader onNavigateHome={() => setSelectedId(null)} />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {!selected ? (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                {t.allegations.title}
              </h1>
              <p className="mt-1 text-sm text-[#6E6E73]">{t.allegations.subtitle}</p>
            </div>

            {/* Clean KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: t.allegations.kpiTotal, value: kpi.total },
                { label: t.allegations.kpiActive, value: kpi.active },
                { label: t.allegations.kpiForwarded, value: kpi.police },
                { label: t.allegations.kpiRejected, value: kpi.rejected },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-2xl border border-[#E5E5EA] bg-white px-4 py-3.5"
                >
                  <p className="text-xs font-medium text-[#86868B]">{card.label}</p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                    {card.value}
                  </p>
                </div>
              ))}
            </div>

            {/* Search & Segmented Filter Bar (NO duplicate + New Report button here) */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex rounded-full bg-[#E5E5EA]/70 p-1">
                {(
                  [
                    ['all', t.allegations.filterAll],
                    ['active', t.allegations.filterActive],
                    ['rejected', t.allegations.filterRejected],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                      filter === key
                        ? 'bg-white text-[#1D1D1F] shadow-sm'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-72">
                <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.common.searchPlaceholder}
                  className="w-full rounded-full border border-[#D2D2D7] bg-white py-2 pl-9 pr-4 text-xs text-[#1D1D1F] placeholder:text-[#86868B] focus:border-[#0071E3] focus:outline-none"
                />
              </div>
            </div>

            {/* Clean Scannable Allegations List */}
            {filteredReports.length === 0 ? (
              <div className="rounded-3xl border border-[#E5E5EA] bg-white p-12 text-center text-sm text-[#6E6E73]">
                {t.allegations.empty}
              </div>
            ) : (
              <div className="overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white divide-y divide-[#F2F2F7]">
                {filteredReports.map((report) => {
                  const typeTitle =
                    (t.reportForm.types as Record<string, string>)[report.chadabazi_type] ||
                    report.chadabazi_type;
                  return (
                    <button
                      key={report.report_id}
                      type="button"
                      onClick={() => {
                        setSelectedId(report.report_id);
                        setFeedback(null);
                        setAppealDraft('');
                        setMessageDraft('');
                      }}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#F5F5F7]/70"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                            #{report.case_code}
                          </span>
                          <StatusPill status={report.status} />
                          {report.fast_track && <FastTrackBadge />}
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-[#1D1D1F]">
                          {typeTitle}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#6E6E73]">
                          {formatLocation(report.location_id)} · {t.common.bdt}{' '}
                          {report.amount_demanded.toLocaleString()} · {report.incident_date}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-[#0071E3]">
                        <span className="hidden sm:inline">{t.common.viewDetails}</span>
                        <ChevronRightIcon className="h-4 w-4 text-[#A1A1A6]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Dedicated Full Case Detail View */
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setFeedback(null);
              }}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0071E3] hover:underline"
            >
              <ChevronLeftIcon className="h-4 w-4" />
              <span>{t.allegations.backToList}</span>
            </button>

            {feedback && (
              <div
                className={`rounded-2xl border px-4 py-3 text-xs font-medium ${
                  feedback.type === 'err'
                    ? 'border-[#FAC5C5] bg-[#FDECEC] text-[#D70015]'
                    : 'border-[#B8E6C8] bg-[#E9F9EF] text-[#1D8348]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Case Header Card */}
            <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                      #{selected.case_code}
                    </span>
                    <StatusPill status={selected.status} />
                    {selected.fast_track && <FastTrackBadge />}
                    {selected.urgency_assessment && (
                      <UrgencyPill level={selected.urgency_assessment.level} />
                    )}
                  </div>
                  <h1 className="mt-2 text-xl font-semibold text-[#1D1D1F]">
                    {(t.reportForm.types as Record<string, string>)[selected.chadabazi_type] ||
                      selected.chadabazi_type}
                  </h1>
                  <p className="mt-1 text-xs text-[#6E6E73]">
                    {formatLocation(selected.location_id)} · {t.common.bdt}{' '}
                    {selected.amount_demanded.toLocaleString()} · {selected.incident_date}
                  </p>
                </div>
              </div>

              {/* Progress Stepper (for non-rejected reports) */}
              {selected.status !== 'Rejected' && (
                <div className="mt-6 border-t border-[#F2F2F7] pt-5">
                  <p className="mb-3 text-xs font-medium text-[#86868B]">
                    {t.allegations.lifecycleHeading}
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                    {LIFECYCLE_STEPS.map((step, idx) => {
                      const activeIdx = LIFECYCLE_STEPS.indexOf(
                        selected.status as (typeof LIFECYCLE_STEPS)[number]
                      );
                      const reached = idx <= activeIdx;
                      return (
                        <div
                          key={step}
                          className={`rounded-xl px-2.5 py-2 text-center text-[11px] font-medium ${
                            reached
                              ? 'bg-[#EBF4FF] text-[#0071E3]'
                              : 'bg-[#F5F5F7] text-[#86868B]'
                          }`}
                        >
                          {(t.statuses as Record<string, string>)[step] ?? step}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Metrics Row */}
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
                  <p className="text-[11px] font-medium text-[#86868B]">
                    {t.allegations.daysSinceFiling}
                  </p>
                  <p className="mt-1 text-base font-semibold text-[#1D1D1F]">
                    {daysSince(selected.created_at)}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
                  <p className="text-[11px] font-medium text-[#86868B]">
                    {t.allegations.policeStage}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#1D1D1F]">
                    {latestUpdate?.stage || '—'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
                  <p className="text-[11px] font-medium text-[#86868B]">
                    {t.allegations.expectedDays}
                  </p>
                  <p className="mt-1 text-base font-semibold text-[#1D1D1F]">
                    {latestUpdate ? latestUpdate.expected_days : '—'}
                  </p>
                </div>
              </div>
            </section>

            {/* Details & Evidence */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-7">
                <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <h2 className="text-sm font-semibold text-[#1D1D1F]">
                    {t.allegations.detailsHeading}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#3A3A3C]">
                    {selected.description}
                  </p>
                  {selected.accused_description && (
                    <div className="mt-4 rounded-2xl bg-[#F5F5F7] p-3.5 text-xs text-[#48484A]">
                      <span className="font-semibold text-[#1D1D1F]">{t.staff.accusedInfo}: </span>
                      {selected.accused_description}
                    </div>
                  )}
                </section>

                <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <h2 className="text-sm font-semibold text-[#1D1D1F]">
                    {t.allegations.evidenceHeading}
                  </h2>
                  {selected.evidence.length === 0 ? (
                    <p className="mt-2 text-xs text-[#86868B]">{t.allegations.noEvidence}</p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {selected.evidence.map((ev) => (
                        <li
                          key={ev.evidence_id}
                          className="rounded-2xl border border-[#E5E5EA] bg-[#F5F5F7] p-3.5 text-xs"
                        >
                          <div className="flex items-center gap-2 font-medium text-[#1D1D1F]">
                            <FileIcon className="h-4 w-4 text-[#0071E3]" />
                            <span>{ev.file_name}</span>
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] uppercase text-[#6E6E73]">
                              {ev.file_type}
                            </span>
                          </div>
                          <p className="mt-1.5 break-all font-mono text-[11px] text-[#6E6E73]">
                            SHA-256: {ev.sha256}
                          </p>
                          <p className="mt-1 text-[11px] text-[#1D8348]">{ev.verification_note}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Rejection & One-Time Appeal */}
                {selected.status === 'Rejected' && (
                  <section className="rounded-3xl border border-[#FAC5C5] bg-[#FDECEC]/60 p-6">
                    <h2 className="text-sm font-semibold text-[#D70015]">
                      {t.allegations.rejectionReason}
                    </h2>
                    <p className="mt-1 text-xs font-medium text-[#9B1C1C]">
                      {(t.staff.rejectionCategories as Record<string, string>)[
                        rejectionReview?.rejection_category || ''
                      ] ||
                        rejectionReview?.rejection_category ||
                        '—'}
                    </p>
                    <p className="mt-2 text-sm text-[#1D1D1F]">
                      {rejectionReview?.reason || '—'}
                    </p>

                    <div className="mt-5 border-t border-[#FAC5C5] pt-4">
                      <h3 className="text-xs font-semibold text-[#1D1D1F]">
                        {t.allegations.appealHeading}
                      </h3>
                      {selected.appeal ? (
                        <div className="mt-2 rounded-2xl bg-white p-3.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[#6E6E73]">{t.allegations.appealStatusLabel}</span>
                            <StatusPill status={selected.appeal.status} />
                          </div>
                          <p className="mt-2 text-[#1D1D1F]">{selected.appeal.reason}</p>
                        </div>
                      ) : (
                        <div className="mt-2.5 space-y-2.5">
                          <textarea
                            rows={3}
                            value={appealDraft}
                            onChange={(e) => setAppealDraft(e.target.value)}
                            placeholder={t.allegations.appealPlaceholder}
                            className="w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleAppealSubmit}
                            className="rounded-xl bg-[#D70015] px-4 py-2 text-xs font-medium text-white hover:bg-[#B80012]"
                          >
                            {t.allegations.appealButton}
                          </button>
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </div>

              {/* Right Column: Police Timeline & Anonymous Messaging */}
              <div className="space-y-6 lg:col-span-5">
                <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <h2 className="text-sm font-semibold text-[#1D1D1F]">
                    {t.allegations.policeUpdatesHeading}
                  </h2>
                  {selected.case_updates.length === 0 ? (
                    <p className="mt-3 text-xs text-[#86868B]">{t.allegations.noPoliceUpdates}</p>
                  ) : (
                    <ol className="mt-4 space-y-3">
                      {selected.case_updates.map((upd) => (
                        <li
                          key={upd.update_id}
                          className="rounded-2xl border border-[#E5E5EA] bg-[#F5F5F7] p-3.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#1D1D1F]">{upd.stage}</span>
                            <span className="text-[11px] text-[#86868B]">
                              {new Date(upd.created_at).toLocaleDateString()}
                            </span>
                          </div>
                          <p className="mt-1.5 leading-relaxed text-[#48484A]">{upd.details}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                {['Valid', 'Forwarded to police', 'Under investigation', 'Closed'].includes(
                  selected.status
                ) && (
                  <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                    <h2 className="text-sm font-semibold text-[#1D1D1F]">
                      {t.allegations.messagesHeading}
                    </h2>
                    <div className="mt-3 max-h-56 space-y-2.5 overflow-y-auto rounded-2xl bg-[#F5F5F7] p-3.5">
                      {selected.messages.length === 0 ? (
                        <p className="text-xs text-[#86868B]">{t.allegations.noMessages}</p>
                      ) : (
                        selected.messages.map((msg) => {
                          const isMine = msg.sender_role === 'victim';
                          return (
                            <div
                              key={msg.message_id}
                              className={`rounded-2xl px-3.5 py-2.5 text-xs ${
                                isMine
                                  ? 'ml-6 bg-[#0071E3] text-white'
                                  : 'mr-6 border border-[#E5E5EA] bg-white text-[#1D1D1F]'
                              }`}
                            >
                              <span className="block text-[10px] font-semibold opacity-75">
                                {isMine ? t.allegations.youAnon : t.allegations.caseOfficerSender}
                              </span>
                              <p className="mt-0.5 leading-relaxed">{msg.body}</p>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <form onSubmit={handleMessageSubmit} className="mt-3 flex gap-2">
                      <input
                        type="text"
                        value={messageDraft}
                        onChange={(e) => setMessageDraft(e.target.value)}
                        placeholder={t.allegations.messagePlaceholder}
                        className="flex-1 rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2 text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED]"
                      >
                        {t.allegations.sendMessage}
                      </button>
                    </form>
                  </section>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

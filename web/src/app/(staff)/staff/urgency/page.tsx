'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp } from '../../../../lib/appStore';
import { type UrgencyLevel } from '../../../../lib/caseLifecycle';
import AppHeader from '../../../../components/AppHeader';
import { FastTrackBadge, StatusPill, UrgencyPill } from '../../../../components/StatusBadges';
import { ChevronLeftIcon, ChevronRightIcon, FileIcon } from '../../../../components/Icons';

const URGENCY_ORDER: Record<string, number> = {
  Critical: 1,
  High: 2,
  Medium: 3,
  Low: 4,
};

export default function UrgencyReviewerPage() {
  const router = useRouter();
  const { ready, currentUser, reports, t, formatLocation, saveUrgencyAssessment } = useApp();

  const [filter, setFilter] = useState<'unassigned' | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [level, setLevel] = useState<UrgencyLevel>('High');
  const [score, setScore] = useState(75);
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!currentUser) {
      router.replace('/');
    } else if (currentUser.role !== 'urgency_reviewer') {
      router.replace(getHomePathForRole(currentUser.role));
    }
  }, [ready, currentUser, router]);

  const queue = useMemo(() => {
    return reports
      .filter((r) => r.status === 'Valid' || (r.fast_track && r.status === 'Under review'))
      .sort((a, b) => {
        if (a.fast_track !== b.fast_track) return Number(b.fast_track) - Number(a.fast_track);
        const rankA = a.urgency_assessment ? URGENCY_ORDER[a.urgency_assessment.level] : 5;
        const rankB = b.urgency_assessment ? URGENCY_ORDER[b.urgency_assessment.level] : 5;
        if (rankA !== rankB) return rankA - rankB;
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });
  }, [reports]);

  const unassignedCount = useMemo(
    () => queue.filter((r) => !r.urgency_assessment).length,
    [queue]
  );

  const visibleQueue = useMemo(
    () => (filter === 'unassigned' ? queue.filter((r) => !r.urgency_assessment) : queue),
    [queue, filter]
  );

  const selected = useMemo(
    () => queue.find((r) => r.report_id === selectedId) ?? null,
    [queue, selectedId]
  );

  if (!ready || !currentUser || currentUser.role !== 'urgency_reviewer') {
    return null;
  }

  const openCase = (reportId: string) => {
    const match = queue.find((r) => r.report_id === reportId);
    setSelectedId(reportId);
    setLevel(match?.urgency_assessment?.level ?? (match?.fast_track ? 'Critical' : 'High'));
    setScore(match?.urgency_assessment?.score ?? (match?.fast_track ? 90 : 75));
    setNote(match?.urgency_assessment?.note ?? '');
    setFeedback(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    saveUrgencyAssessment({
      reportId: selected.report_id,
      level,
      score,
      note,
    });
    setFeedback(t.staff.urgencySaved);
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <AppHeader onNavigateHome={() => setSelectedId(null)} />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {!selected ? (
          /* View 1: Clean, Scannable Front Queue List */
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                  {t.staff.urgencyQueueTitle}
                </h1>
                <p className="mt-1 text-sm text-[#6E6E73]">{t.staff.urgencyQueueSubtitle}</p>
              </div>

              <div className="inline-flex rounded-full bg-[#E5E5EA]/70 p-1">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                    filter === 'all'
                      ? 'bg-white text-[#1D1D1F] shadow-sm'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {t.staff.filterAllCases} ({queue.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('unassigned')}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                    filter === 'unassigned'
                      ? 'bg-white text-[#1D1D1F] shadow-sm'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {t.staff.filterUnassigned} ({unassignedCount})
                </button>
              </div>
            </div>

            {visibleQueue.length === 0 ? (
              <div className="rounded-3xl border border-[#E5E5EA] bg-white p-12 text-center text-sm text-[#6E6E73]">
                {t.staff.noUrgencyCases}
              </div>
            ) : (
              <div className="overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white divide-y divide-[#F2F2F7]">
                {visibleQueue.map((item) => {
                  const typeLabel =
                    (t.reportForm.types as Record<string, string>)[item.chadabazi_type] ||
                    item.chadabazi_type;
                  return (
                    <button
                      key={item.report_id}
                      type="button"
                      onClick={() => openCase(item.report_id)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#F5F5F7]/70"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                            #{item.case_code}
                          </span>
                          <UrgencyPill level={item.urgency_assessment?.level} />
                          {item.fast_track && <FastTrackBadge />}
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-[#1D1D1F]">
                          {typeLabel}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#6E6E73]">
                          {formatLocation(item.location_id)} · {t.common.bdt}{' '}
                          {item.amount_demanded.toLocaleString()} · {item.incident_date}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#0071E3]">
                        <span>{t.common.assessCase}</span>
                        <ChevronRightIcon className="h-4 w-4 text-[#A1A1A6]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* View 2: Focused Urgency Assessment Detail View */
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0071E3] hover:underline"
            >
              <ChevronLeftIcon className="h-4 w-4" />
              <span>{t.staff.backToQueue}</span>
            </button>

            {feedback && (
              <div className="rounded-2xl border border-[#B8E6C8] bg-[#E9F9EF] px-4 py-3 text-xs font-medium text-[#1D8348]">
                {feedback}
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="space-y-6 lg:col-span-7">
                <div className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                      #{selected.case_code}
                    </span>
                    <StatusPill status={selected.status} />
                    <UrgencyPill level={selected.urgency_assessment?.level} />
                    {selected.fast_track && <FastTrackBadge />}
                  </div>

                  <h1 className="mt-2 text-xl font-semibold text-[#1D1D1F]">
                    {(t.reportForm.types as Record<string, string>)[selected.chadabazi_type] ||
                      selected.chadabazi_type}
                  </h1>

                  <dl className="mt-4 grid grid-cols-1 gap-3 rounded-2xl bg-[#F5F5F7] p-4 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-[#86868B]">{t.staff.location}</dt>
                      <dd className="mt-0.5 font-medium text-[#1D1D1F]">
                        {formatLocation(selected.location_id)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#86868B]">{t.staff.amountDemanded}</dt>
                      <dd className="mt-0.5 font-medium text-[#1D1D1F]">
                        {t.common.bdt} {selected.amount_demanded.toLocaleString()}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#86868B]">{t.staff.incidentDate}</dt>
                      <dd className="mt-0.5 font-medium text-[#1D1D1F]">
                        {selected.incident_date}
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-4 text-sm leading-relaxed text-[#3A3A3C]">
                    {selected.description}
                  </p>
                  {selected.accused_description && (
                    <div className="mt-3 rounded-2xl bg-[#F5F5F7] p-3.5 text-xs text-[#48484A]">
                      <span className="font-semibold text-[#1D1D1F]">{t.staff.accusedInfo}: </span>
                      {selected.accused_description}
                    </div>
                  )}
                </div>

                <div className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <h2 className="text-sm font-semibold text-[#1D1D1F]">
                    {t.staff.attachedEvidence} ({selected.evidence.length})
                  </h2>
                  {selected.evidence.length === 0 ? (
                    <p className="mt-2 text-xs text-[#86868B]">{t.allegations.noEvidence}</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {selected.evidence.map((ev) => (
                        <li
                          key={ev.evidence_id}
                          className="flex items-center justify-between rounded-2xl bg-[#F5F5F7] px-3.5 py-2.5 text-xs"
                        >
                          <span className="flex items-center gap-2 font-medium text-[#1D1D1F]">
                            <FileIcon className="h-4 w-4 text-[#0071E3]" />
                            {ev.file_name}
                          </span>
                          <span className="uppercase text-[#86868B]">{ev.file_type}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>

              <section className="lg:col-span-5">
                <form
                  onSubmit={handleSave}
                  className="sticky top-20 space-y-5 rounded-3xl border border-[#E5E5EA] bg-white p-6"
                >
                  <h2 className="text-base font-semibold text-[#1D1D1F]">
                    {t.staff.assignUrgencyHeading}
                  </h2>

                  <div>
                    <label className="block text-xs font-medium text-[#6E6E73]">
                      {t.staff.urgencyLevelLabel}
                    </label>
                    <select
                      value={level}
                      onChange={(e) => setLevel(e.target.value as UrgencyLevel)}
                      className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                    >
                      <option value="Critical">{t.staff.slaOptions.Critical}</option>
                      <option value="High">{t.staff.slaOptions.High}</option>
                      <option value="Medium">{t.staff.slaOptions.Medium}</option>
                      <option value="Low">{t.staff.slaOptions.Low}</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="text-[#6E6E73]">{t.staff.riskScoreLabel}</span>
                      <span className="font-semibold text-[#1D1D1F]">{score} / 100</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={100}
                      value={score}
                      onChange={(e) => setScore(Number(e.target.value))}
                      className="mt-2 w-full accent-[#0071E3]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#6E6E73]">
                      {t.staff.assessmentNoteLabel}
                    </label>
                    <textarea
                      rows={4}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={t.staff.assessmentNotePlaceholder}
                      className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                    />
                  </div>

                  {selected.urgency_assessment && (
                    <div className="rounded-2xl bg-[#F5F5F7] p-3 text-xs text-[#6E6E73]">
                      <span>{t.staff.slaDeadline}: </span>
                      <span className="font-medium text-[#1D1D1F]">
                        {new Date(selected.urgency_assessment.due_at).toLocaleString()}
                      </span>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#0071E3] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0077ED]"
                  >
                    {t.staff.saveUrgency}
                  </button>
                </form>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

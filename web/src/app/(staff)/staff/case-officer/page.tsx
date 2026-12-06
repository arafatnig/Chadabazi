'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp } from '../../../../lib/appStore';
import { fetchNextSimulatedPoliceUpdate } from '../../../../lib/simulatedPoliceFeed';
import AppHeader from '../../../../components/AppHeader';
import { FastTrackBadge, StatusPill, UrgencyPill } from '../../../../components/StatusBadges';
import { ChevronLeftIcon, ChevronRightIcon } from '../../../../components/Icons';

export default function CaseOfficerPage() {
  const router = useRouter();
  const { ready, currentUser, reports, t, formatLocation, publishPoliceUpdate, sendMessage } =
    useApp();

  const [tab, setTab] = useState<'active' | 'closed'>('active');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stage, setStage] = useState('');
  const [expectedDays, setExpectedDays] = useState('7');
  const [nextStatus, setNextStatus] = useState<
    'Forwarded to police' | 'Under investigation' | 'Closed'
  >('Forwarded to police');
  const [details, setDetails] = useState('');
  const [replyText, setReplyText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!currentUser) {
      router.replace('/');
    } else if (currentUser.role !== 'case_officer') {
      router.replace(getHomePathForRole(currentUser.role));
    }
  }, [ready, currentUser, router]);

  const actionableCases = useMemo(() => {
    return reports
      .filter((r) =>
        ['Valid', 'Forwarded to police', 'Under investigation', 'Closed'].includes(r.status)
      )
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [reports]);

  const activeList = useMemo(
    () => actionableCases.filter((r) => r.status !== 'Closed'),
    [actionableCases]
  );
  const closedList = useMemo(
    () => actionableCases.filter((r) => r.status === 'Closed'),
    [actionableCases]
  );
  const visibleList = tab === 'active' ? activeList : closedList;

  const selected = useMemo(
    () => actionableCases.find((r) => r.report_id === selectedId) ?? null,
    [actionableCases, selectedId]
  );

  if (!ready || !currentUser || currentUser.role !== 'case_officer') {
    return null;
  }

  const openCase = (reportId: string) => {
    setSelectedId(reportId);
    setStage('');
    setExpectedDays('7');
    setDetails('');
    setNextStatus('Forwarded to police');
    setReplyText('');
    setFeedback(null);
  };

  const handlePullSimulated = () => {
    if (!selected) return;
    const sim = fetchNextSimulatedPoliceUpdate(selected.case_code, selected.case_updates.length);
    setStage(sim.stage);
    setExpectedDays(String(sim.expectedDays));
    setDetails(sim.details);
    setNextStatus(sim.recommendedReportStatus);
    setFeedback(t.staff.simulatedLoaded);
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    publishPoliceUpdate({
      reportId: selected.report_id,
      stage,
      expectedDays: Number(expectedDays) || 0,
      nextStatus,
      details,
    });
    setStage('');
    setDetails('');
    setFeedback(t.staff.updatePublished);
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    sendMessage(selected.report_id, replyText);
    setReplyText('');
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <AppHeader onNavigateHome={() => setSelectedId(null)} />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {!selected ? (
          /* View 1: Clean Front Case List */
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                  {t.staff.officerDeskTitle}
                </h1>
                <p className="mt-1 text-sm text-[#6E6E73]">{t.staff.officerDeskSubtitle}</p>
              </div>

              <div className="inline-flex rounded-full bg-[#E5E5EA]/70 p-1">
                <button
                  type="button"
                  onClick={() => setTab('active')}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                    tab === 'active'
                      ? 'bg-white text-[#1D1D1F] shadow-sm'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {t.staff.filterActionable} ({activeList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('closed')}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                    tab === 'closed'
                      ? 'bg-white text-[#1D1D1F] shadow-sm'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {t.staff.filterClosed} ({closedList.length})
                </button>
              </div>
            </div>

            {visibleList.length === 0 ? (
              <div className="rounded-3xl border border-[#E5E5EA] bg-white p-12 text-center text-sm text-[#6E6E73]">
                {t.staff.noOfficerCases}
              </div>
            ) : (
              <div className="overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white divide-y divide-[#F2F2F7]">
                {visibleList.map((item) => {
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
                          <StatusPill status={item.status} />
                          <UrgencyPill level={item.urgency_assessment?.level} />
                          {item.fast_track && <FastTrackBadge />}
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-[#1D1D1F]">
                          {typeLabel}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#6E6E73]">
                          {formatLocation(item.location_id)} · {t.common.bdt}{' '}
                          {item.amount_demanded.toLocaleString()}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#0071E3]">
                        <span>{t.common.openCase}</span>
                        <ChevronRightIcon className="h-4 w-4 text-[#A1A1A6]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* View 2: Focused Single-Case Liaison Workspace */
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
              <div className="rounded-2xl border border-[#BFE0FF] bg-[#EBF4FF] px-4 py-3 text-xs font-medium text-[#0071E3]">
                {feedback}
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7 Cols: Case Overview, Police Update Publisher & Timeline */}
              <div className="space-y-6 lg:col-span-7">
                <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                      #{selected.case_code}
                    </span>
                    <StatusPill status={selected.status} />
                    <UrgencyPill level={selected.urgency_assessment?.level} />
                  </div>
                  <h1 className="mt-2 text-xl font-semibold text-[#1D1D1F]">
                    {(t.reportForm.types as Record<string, string>)[selected.chadabazi_type] ||
                      selected.chadabazi_type}
                  </h1>
                  <p className="mt-1 text-xs text-[#6E6E73]">
                    {formatLocation(selected.location_id)} · {t.common.bdt}{' '}
                    {selected.amount_demanded.toLocaleString()} · {selected.incident_date}
                  </p>
                  <p className="mt-4 text-sm leading-relaxed text-[#3A3A3C]">
                    {selected.description}
                  </p>
                </section>

                <section className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-[#1D1D1F]">
                      {t.staff.policeActionHeading}
                    </h2>
                    <button
                      type="button"
                      onClick={handlePullSimulated}
                      className="rounded-full bg-[#EFEAFF] px-3.5 py-1.5 text-xs font-medium text-[#5856D6] transition-colors hover:bg-[#E2D9FF]"
                    >
                      {t.staff.pullSimulatedUpdate}
                    </button>
                  </div>

                  <form onSubmit={handlePublish} className="mt-5 space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#6E6E73]">
                          {t.staff.policeStageLabel}
                        </label>
                        <input
                          type="text"
                          required
                          value={stage}
                          onChange={(e) => setStage(e.target.value)}
                          placeholder={t.staff.policeStagePlaceholder}
                          className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#6E6E73]">
                          {t.staff.expectedDaysLabel}
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={expectedDays}
                          onChange={(e) => setExpectedDays(e.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#6E6E73]">
                        {t.staff.caseStatusLabel}
                      </label>
                      <select
                        value={nextStatus}
                        onChange={(e) =>
                          setNextStatus(
                            e.target.value as
                              | 'Forwarded to police'
                              | 'Under investigation'
                              | 'Closed'
                          )
                        }
                        className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                      >
                        <option value="Forwarded to police">
                          {t.statuses['Forwarded to police']}
                        </option>
                        <option value="Under investigation">
                          {t.statuses['Under investigation']}
                        </option>
                        <option value="Closed">{t.statuses.Closed}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#6E6E73]">
                        {t.staff.updateDetailsLabel}
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        placeholder={t.staff.updateDetailsPlaceholder}
                        className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      className="rounded-xl bg-[#0071E3] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0077ED]"
                    >
                      {t.staff.publishUpdate}
                    </button>
                  </form>

                  {selected.case_updates.length > 0 && (
                    <div className="mt-6 border-t border-[#F2F2F7] pt-5">
                      <h3 className="text-xs font-semibold text-[#86868B]">
                        {t.allegations.policeUpdatesHeading}
                      </h3>
                      <ol className="mt-3 space-y-2.5">
                        {selected.case_updates.map((upd) => (
                          <li
                            key={upd.update_id}
                            className="rounded-2xl bg-[#F5F5F7] p-3.5 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[#1D1D1F]">{upd.stage}</span>
                              <span className="text-[11px] text-[#86868B]">
                                {new Date(upd.created_at).toLocaleDateString()}
                              </span>
                            </div>
                            <p className="mt-1 text-[#48484A]">{upd.details}</p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </section>
              </div>

              {/* Right 5 Cols: Anonymous Victim Chat */}
              <section className="lg:col-span-5">
                <div className="sticky top-20 rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <h2 className="text-sm font-semibold text-[#1D1D1F]">
                    {t.staff.anonymousThread}
                  </h2>

                  <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto rounded-2xl bg-[#F5F5F7] p-3.5">
                    {selected.messages.length === 0 ? (
                      <p className="text-xs text-[#86868B]">{t.allegations.noMessages}</p>
                    ) : (
                      selected.messages.map((msg) => {
                        const isOfficer = msg.sender_role === 'case_officer';
                        return (
                          <div
                            key={msg.message_id}
                            className={`rounded-2xl px-3.5 py-2.5 text-xs ${
                              isOfficer
                                ? 'ml-6 bg-[#0071E3] text-white'
                                : 'mr-6 border border-[#E5E5EA] bg-white text-[#1D1D1F]'
                            }`}
                          >
                            <span className="block text-[10px] font-semibold opacity-75">
                              {isOfficer ? t.allegations.caseOfficerSender : t.roles.victim}
                            </span>
                            <p className="mt-0.5 leading-relaxed">{msg.body}</p>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <form onSubmit={handleSendReply} className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={t.staff.officerReplyPlaceholder}
                      className="flex-1 rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2 text-xs text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED]"
                    >
                      {t.allegations.sendMessage}
                    </button>
                  </form>
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

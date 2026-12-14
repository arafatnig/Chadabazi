'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp, type EvidenceFile } from '../../../../lib/appStore';
import AppHeader from '../../../../components/AppHeader';
import { FastTrackBadge, StatusPill } from '../../../../components/StatusBadges';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  FileIcon,
} from '../../../../components/Icons';

const INITIAL_CHECKS = {
  c1: false,
  c2: false,
  c3: false,
  c4: false,
};

export default function EvidenceReviewerPage() {
  const router = useRouter();
  const { ready, currentUser, reports, t, formatLocation, submitEvidenceReview } = useApp();

  const [tab, setTab] = useState<'pending' | 'completed'>('pending');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [decisionMode, setDecisionMode] = useState<'valid' | 'rejected'>('valid');
  const [checks, setChecks] = useState(INITIAL_CHECKS);
  const [rejectionCategory, setRejectionCategory] = useState('insufficient_evidence');
  const [rejectionReason, setRejectionReason] = useState('');
  const [expandedHashes, setExpandedHashes] = useState<Record<string, boolean>>({});
  const [inspectedFile, setInspectedFile] = useState<EvidenceFile | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!currentUser) {
      router.replace('/');
    } else if (currentUser.role !== 'evidence_reviewer') {
      router.replace(getHomePathForRole(currentUser.role));
    }
  }, [ready, currentUser, router]);

  const assignedCases = useMemo(() => {
    if (!currentUser) return [];
    return reports
      .map((r) => ({
        report: r,
        myReview: r.evidence_reviews.find((er) => er.reviewer_id === currentUser.user_id),
      }))
      .filter((item): item is { report: typeof item.report; myReview: NonNullable<typeof item.myReview> } =>
        Boolean(item.myReview)
      )
      .sort((a, b) => Number(b.report.fast_track) - Number(a.report.fast_track));
  }, [reports, currentUser]);

  const pendingList = useMemo(
    () => assignedCases.filter((item) => item.myReview.decision === 'pending'),
    [assignedCases]
  );
  const completedList = useMemo(
    () => assignedCases.filter((item) => item.myReview.decision !== 'pending'),
    [assignedCases]
  );

  const visibleList = tab === 'pending' ? pendingList : completedList;
  const selectedItem = useMemo(
    () => assignedCases.find((item) => item.report.report_id === selectedReportId) ?? null,
    [assignedCases, selectedReportId]
  );

  if (!ready || !currentUser || currentUser.role !== 'evidence_reviewer') {
    return null;
  }

  const openCase = (reportId: string) => {
    setSelectedReportId(reportId);
    setDecisionMode('valid');
    setChecks(INITIAL_CHECKS);
    setRejectionCategory('insufficient_evidence');
    setRejectionReason('');
    setExpandedHashes({});
    setFeedback(null);
  };

  const handleSubmitDecision = async () => {
    if (!selectedItem) return;
    setFeedback(null);

    if (decisionMode === 'valid') {
      if (!Object.values(checks).every(Boolean)) {
        setFeedback({ type: 'err', text: t.staff.checklistError });
        return;
      }
    } else {
      if (rejectionReason.trim().length < 10) {
        setFeedback({ type: 'err', text: t.staff.rejectionError });
        return;
      }
    }

    const res = await submitEvidenceReview({
      reportId: selectedItem.report.report_id,
      decision: decisionMode,
      rejectionCategory: decisionMode === 'rejected' ? rejectionCategory : null,
      reason: decisionMode === 'rejected' ? rejectionReason.trim() : null,
    });

    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error || 'Error' });
      return;
    }

    setFeedback({ type: 'ok', text: t.staff.reviewSubmitted });
    setTimeout(() => {
      setSelectedReportId(null);
      setFeedback(null);
    }, 650);
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <AppHeader onNavigateHome={() => setSelectedReportId(null)} />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {!selectedItem ? (
          /* View 1: Full-Width Uncongested Queue */
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#1D1D1F]">
                  {t.staff.evidenceQueueTitle}
                </h1>
                <p className="mt-1 text-sm text-[#6E6E73]">{t.staff.evidenceQueueSubtitle}</p>
              </div>

              <div className="inline-flex rounded-full bg-[#E5E5EA]/70 p-1">
                <button
                  type="button"
                  onClick={() => setTab('pending')}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                    tab === 'pending'
                      ? 'bg-white text-[#1D1D1F] shadow-sm'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {t.staff.pendingTab} ({pendingList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('completed')}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                    tab === 'completed'
                      ? 'bg-white text-[#1D1D1F] shadow-sm'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {t.staff.completedTab} ({completedList.length})
                </button>
              </div>
            </div>

            {visibleList.length === 0 ? (
              <div className="rounded-3xl border border-[#E5E5EA] bg-white p-12 text-center text-sm text-[#6E6E73]">
                {tab === 'pending' ? t.staff.noPendingReviews : t.staff.noCompletedReviews}
              </div>
            ) : (
              <div className="overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white divide-y divide-[#F2F2F7]">
                {visibleList.map(({ report, myReview }) => {
                  const typeLabel =
                    (t.reportForm.types as Record<string, string>)[report.chadabazi_type] ||
                    report.chadabazi_type;
                  const fileCount = report.evidence.length;
                  return (
                    <button
                      key={report.report_id}
                      type="button"
                      onClick={() => openCase(report.report_id)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#F5F5F7]/70"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                            #{report.case_code}
                          </span>
                          {report.fast_track && <FastTrackBadge />}
                          {tab === 'completed' && <StatusPill status={myReview.decision} />}
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-[#1D1D1F]">
                          {typeLabel}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#6E6E73]">
                          {formatLocation(report.location_id)} · {t.common.bdt}{' '}
                          {report.amount_demanded.toLocaleString()} · {fileCount}{' '}
                          {fileCount === 1 ? t.common.file : t.common.files}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[#0071E3]">
                        <span>{t.common.reviewCase}</span>
                        <ChevronRightIcon className="h-4 w-4 text-[#A1A1A6]" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* View 2: Focused Single-Case Review Workspace */
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => setSelectedReportId(null)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0071E3] hover:underline"
            >
              <ChevronLeftIcon className="h-4 w-4" />
              <span>{t.staff.backToQueue}</span>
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

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7 Cols: Case Dossier & Sanitized Evidence */}
              <section className="space-y-6 lg:col-span-7">
                <div className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#6E6E73]">
                      #{selectedItem.report.case_code}
                    </span>
                    <StatusPill status={selectedItem.report.status} />
                    {selectedItem.report.fast_track && <FastTrackBadge />}
                  </div>

                  <h1 className="mt-2 text-xl font-semibold text-[#1D1D1F]">
                    {(t.reportForm.types as Record<string, string>)[
                      selectedItem.report.chadabazi_type
                    ] || selectedItem.report.chadabazi_type}
                  </h1>

                  <dl className="mt-4 grid grid-cols-1 gap-3 rounded-2xl bg-[#F5F5F7] p-4 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-[#86868B]">{t.staff.location}</dt>
                      <dd className="mt-0.5 font-medium text-[#1D1D1F]">
                        {formatLocation(selectedItem.report.location_id)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#86868B]">{t.staff.amountDemanded}</dt>
                      <dd className="mt-0.5 font-medium text-[#1D1D1F]">
                        {t.common.bdt} {selectedItem.report.amount_demanded.toLocaleString()}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#86868B]">{t.staff.incidentDate}</dt>
                      <dd className="mt-0.5 font-medium text-[#1D1D1F]">
                        {selectedItem.report.incident_date}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[#86868B]">
                      {t.staff.dossierHeading}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[#3A3A3C]">
                      {selectedItem.report.description}
                    </p>
                    {selectedItem.report.accused_description && (
                      <div className="mt-3 rounded-2xl bg-[#F5F5F7] p-3.5 text-xs text-[#48484A]">
                        <span className="font-semibold text-[#1D1D1F]">{t.staff.accusedInfo}: </span>
                        {selectedItem.report.accused_description}
                      </div>
                    )}
                  </div>
                </div>

                {/* Evidence List with Collapsible SHA-256 & File Inspector */}
                <div className="rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <h2 className="text-sm font-semibold text-[#1D1D1F]">
                    {t.staff.attachedEvidence} ({selectedItem.report.evidence.length})
                  </h2>

                  {selectedItem.report.evidence.length === 0 ? (
                    <p className="mt-3 text-xs text-[#D70015]">{t.allegations.noEvidence}</p>
                  ) : (
                    <ul className="mt-4 space-y-3">
                      {selectedItem.report.evidence.map((ev) => {
                        const hashOpen = Boolean(expandedHashes[ev.evidence_id]);
                        return (
                          <li
                            key={ev.evidence_id}
                            className="rounded-2xl border border-[#E5E5EA] bg-[#F5F5F7] p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-medium text-[#1D1D1F]">
                                <FileIcon className="h-4 w-4 text-[#0071E3]" />
                                <span>{ev.file_name}</span>
                                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] uppercase text-[#6E6E73]">
                                  {ev.file_type}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedHashes((prev) => ({
                                      ...prev,
                                      [ev.evidence_id]: !prev[ev.evidence_id],
                                    }))
                                  }
                                  className="text-[11px] font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
                                >
                                  {hashOpen ? t.staff.hideHash : t.staff.showHash}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInspectedFile(ev)}
                                  className="rounded-full bg-white px-3 py-1 text-[11px] font-medium text-[#0071E3] shadow-sm hover:bg-[#EBF4FF]"
                                >
                                  {t.staff.inspectFile}
                                </button>
                              </div>
                            </div>
                            <p className="mt-1.5 text-[11px] text-[#1D8348]">
                              {ev.verification_note}
                            </p>
                            {hashOpen && (
                              <p className="mt-2 break-all rounded-xl bg-white p-2.5 font-mono text-[11px] text-[#48484A]">
                                {ev.sha256}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>

              {/* Right 5 Cols: Independent Decision Panel */}
              <section className="lg:col-span-5">
                <div className="sticky top-20 rounded-3xl border border-[#E5E5EA] bg-white p-6">
                  <h2 className="text-base font-semibold text-[#1D1D1F]">
                    {t.staff.decisionHeading}
                  </h2>
                  <p className="mt-1 text-xs text-[#6E6E73]">{t.staff.consensusNote}</p>

                  {selectedItem.myReview.decision !== 'pending' ? (
                    <div className="mt-5 rounded-2xl bg-[#F5F5F7] p-4 text-xs">
                      <p className="text-[#6E6E73]">{t.staff.alreadyReviewed}</p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <StatusPill status={selectedItem.myReview.decision} />
                      </div>
                      {selectedItem.myReview.reason && (
                        <p className="mt-2.5 text-[#1D1D1F]">{selectedItem.myReview.reason}</p>
                      )}
                    </div>
                  ) : (
                    <div className="mt-5 space-y-5">
                      {/* Segmented Approve | Reject */}
                      <div className="grid grid-cols-2 rounded-full bg-[#F2F2F7] p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDecisionMode('valid');
                            setFeedback(null);
                          }}
                          className={`rounded-full py-1.5 text-xs font-medium transition-all ${
                            decisionMode === 'valid'
                              ? 'bg-white text-[#1D8348] shadow-sm'
                              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                          }`}
                        >
                          {t.staff.approveTab}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDecisionMode('rejected');
                            setFeedback(null);
                          }}
                          className={`rounded-full py-1.5 text-xs font-medium transition-all ${
                            decisionMode === 'rejected'
                              ? 'bg-white text-[#D70015] shadow-sm'
                              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                          }`}
                        >
                          {t.staff.rejectTab}
                        </button>
                      </div>

                      {decisionMode === 'valid' ? (
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-[#1D1D1F]">
                            {t.staff.checklistHeading}
                          </p>
                          {(
                            [
                              ['c1', t.staff.check1],
                              ['c2', t.staff.check2],
                              ['c3', t.staff.check3],
                              ['c4', t.staff.check4],
                            ] as const
                          ).map(([key, label], idx) => (
                            <label
                              key={key}
                              className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#E5E5EA] bg-[#F5F5F7]/60 p-3 text-xs text-[#1D1D1F] transition-colors hover:bg-[#F5F5F7]"
                            >
                              <input
                                type="checkbox"
                                checked={checks[key]}
                                onChange={(e) =>
                                  setChecks((prev) => ({ ...prev, [key]: e.target.checked }))
                                }
                                className="mt-0.5 h-4 w-4 accent-[#0071E3]"
                              />
                              <span>
                                <span className="font-semibold text-[#86868B]">{idx + 1}. </span>
                                {label}
                              </span>
                            </label>
                          ))}

                          <button
                            type="button"
                            onClick={handleSubmitDecision}
                            className="mt-2 w-full rounded-xl bg-[#1D8348] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#176B3A]"
                          >
                            {t.staff.submitValid}
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div>
                            <label className="block text-xs font-medium text-[#6E6E73]">
                              {t.staff.rejectionCategory}
                            </label>
                            <select
                              value={rejectionCategory}
                              onChange={(e) => setRejectionCategory(e.target.value)}
                              className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2.5 text-sm text-[#1D1D1F] focus:border-[#D70015] focus:outline-none"
                            >
                              {Object.entries(t.staff.rejectionCategories).map(([val, lbl]) => (
                                <option key={val} value={val}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-[#6E6E73]">
                              {t.staff.rejectionNote}
                            </label>
                            <textarea
                              rows={4}
                              value={rejectionReason}
                              onChange={(e) => setRejectionReason(e.target.value)}
                              placeholder={t.staff.rejectionPlaceholder}
                              className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#D70015] focus:outline-none"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={handleSubmitDecision}
                            className="w-full rounded-xl bg-[#D70015] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#B80012]"
                          >
                            {t.staff.submitReject}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      {/* Evidence File Inspector Modal */}
      {inspectedFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-sm"
            onClick={() => setInspectedFile(null)}
          />
          <div className="relative z-10 w-full max-w-2xl rounded-3xl border border-[#E5E5EA] bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#F2F2F7] pb-3">
              <h3 className="text-sm font-semibold text-[#1D1D1F]">
                {inspectedFile.file_name || inspectedFile.storage_path}
              </h3>
              <button
                type="button"
                onClick={() => setInspectedFile(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#86868B] hover:bg-[#F5F5F7]"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div className="overflow-hidden rounded-2xl bg-[#F5F5F7] p-3 text-center text-[#6E6E73]">
                {inspectedFile.file_type === 'photo' ? (
                  <img
                    src={`/api/evidence/${inspectedFile.evidence_id}`}
                    alt="Sanitized evidence"
                    className="mx-auto max-h-96 w-full rounded-xl object-contain"
                  />
                ) : inspectedFile.file_type === 'video' ? (
                  <video
                    src={`/api/evidence/${inspectedFile.evidence_id}`}
                    controls
                    playsInline
                    className="mx-auto max-h-96 w-full rounded-xl bg-black"
                  />
                ) : inspectedFile.file_type === 'audio' ? (
                  <div className="p-4">
                    <audio
                      src={`/api/evidence/${inspectedFile.evidence_id}`}
                      controls
                      className="w-full"
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <iframe
                      src={`/api/evidence/${inspectedFile.evidence_id}`}
                      title="Document evidence"
                      className="h-96 w-full rounded-xl border border-[#E5E5EA] bg-white"
                    />
                    <a
                      href={`/api/evidence/${inspectedFile.evidence_id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-xs font-medium text-[#0071E3] hover:underline"
                    >
                      Open document in new tab
                    </a>
                  </div>
                )}
                <p className="mt-2.5 text-[11px] text-[#1D8348]">{inspectedFile.verification_note}</p>
              </div>
              <div>
                <p className="font-medium text-[#6E6E73]">{t.staff.shaHash}</p>
                <p className="mt-1 break-all rounded-xl bg-[#F5F5F7] p-2.5 font-mono text-[11px] text-[#1D1D1F]">
                  {inspectedFile.sha256}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

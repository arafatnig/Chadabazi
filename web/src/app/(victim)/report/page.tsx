'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getHomePathForRole, useApp, type ReportRecord } from '../../../lib/appStore';
import AppHeader from '../../../components/AppHeader';
import LocationSelector from '../../../components/LocationSelector';
import { ChevronLeftIcon } from '../../../components/Icons';
import { isValidIncidentDate, todayInDhaka } from '../../../lib/incidentDate';

const DRAFT_KEY = 'chadabazi_report_offline_draft_v3';
const MAX_BYTES = 25 * 1024 * 1024;
// Keep this in sync with the server allow-list: only formats the processing
// service can sanitize are accepted. Anything else is rejected, never stored.
const ALLOWED_EVIDENCE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export default function SubmitReportPage() {
  const router = useRouter();
  const { ready, currentUser, t, submitReport } = useApp();

  const [locationId, setLocationId] = useState<number | null>(null);
  const [chadabaziType, setChadabaziType] = useState<ReportRecord['chadabazi_type']>('shop');
  const [amountDemanded, setAmountDemanded] = useState('');
  const [incidentDate, setIncidentDate] = useState(todayInDhaka);
  const [description, setDescription] = useState('');
  const [accusedDescription, setAccusedDescription] = useState('');
  const [fastTrack, setFastTrack] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!currentUser) {
      router.replace('/');
    } else if (currentUser.role !== 'victim') {
      router.replace(getHomePathForRole(currentUser.role));
    }
  }, [ready, currentUser, router]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.chadabaziType) setChadabaziType(parsed.chadabaziType);
        if (parsed.amountDemanded) setAmountDemanded(parsed.amountDemanded);
        if (parsed.incidentDate && isValidIncidentDate(String(parsed.incidentDate))) {
          setIncidentDate(String(parsed.incidentDate));
        }
        if (parsed.description) setDescription(parsed.description);
        if (parsed.accusedDescription) setAccusedDescription(parsed.accusedDescription);
        setFastTrack(Boolean(parsed.fastTrack));
      }
    } catch {
      localStorage.removeItem(DRAFT_KEY);
    }
  }, []);

  if (!ready || !currentUser || currentUser.role !== 'victim') {
    return null;
  }

  const handleSaveDraft = () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        chadabaziType,
        amountDemanded,
        incidentDate,
        description,
        accusedDescription,
        fastTrack,
      })
    );
    setFeedback({ type: 'ok', text: t.common.draftSaved });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    const oversized = picked.find((f) => f.size > MAX_BYTES);
    if (oversized) {
      setFeedback({ type: 'err', text: `${oversized.name} ${t.reportForm.fileSizeError}` });
      return;
    }
    const unsupported = picked.find(
      (f) => !ALLOWED_EVIDENCE_MIME.has((f.type || '').split(';')[0].trim().toLowerCase())
    );
    if (unsupported) {
      setFeedback({ type: 'err', text: `${unsupported.name} ${t.reportForm.fileTypeError}` });
      return;
    }
    setFeedback(null);
    setFiles(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!locationId) {
      setFeedback({ type: 'err', text: t.reportForm.locationError });
      return;
    }

    if (!isValidIncidentDate(incidentDate)) {
      setFeedback({ type: 'err', text: t.reportForm.dateError });
      return;
    }

    setSubmitting(true);
    const res = await submitReport({
      location_id: locationId,
      chadabazi_type: chadabaziType,
      amount_demanded: amountDemanded ? Number(amountDemanded) : 0,
      incident_date: incidentDate,
      description,
      accused_description: accusedDescription,
      fast_track: fastTrack,
      files,
    });
    setSubmitting(false);

    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error || 'Submission failed.' });
      return;
    }

    localStorage.removeItem(DRAFT_KEY);
    setFeedback({ type: 'ok', text: t.reportForm.submitSuccess });
    setTimeout(() => router.push('/allegations'), 700);
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <AppHeader />

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <button
          type="button"
          onClick={() => router.push('/allegations')}
          className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#0071E3] hover:underline"
        >
          <ChevronLeftIcon className="h-4 w-4" />
          <span>{t.allegations.backToList}</span>
        </button>

        <div className="rounded-3xl border border-[#E5E5EA] bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F2F2F7] pb-5">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-[#1D1D1F]">
                {t.reportForm.pageTitle}
              </h1>
              <p className="mt-1 text-xs text-[#6E6E73]">{t.reportForm.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={handleSaveDraft}
              className="rounded-full border border-[#D2D2D7] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
            >
              {t.common.saveDraft}
            </button>
          </div>

          {feedback && (
            <div
              className={`mt-5 rounded-2xl border px-4 py-3 text-xs font-medium ${
                feedback.type === 'err'
                  ? 'border-[#FAC5C5] bg-[#FDECEC] text-[#D70015]'
                  : 'border-[#B8E6C8] bg-[#E9F9EF] text-[#1D8348]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-6">
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[#1D1D1F]">
                {t.reportForm.locationHeading}
              </h2>
              <LocationSelector
                selectedLocationId={locationId}
                onSelectLocation={setLocationId}
              />
            </section>

            <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.reportForm.typeLabel}
                </label>
                <select
                  value={chadabaziType}
                  onChange={(e) =>
                    setChadabaziType(e.target.value as ReportRecord['chadabazi_type'])
                  }
                  className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                >
                  <option value="shop">{t.reportForm.types.shop}</option>
                  <option value="transport">{t.reportForm.types.transport}</option>
                  <option value="construction">{t.reportForm.types.construction}</option>
                  <option value="street">{t.reportForm.types.street}</option>
                  <option value="other">{t.reportForm.types.other}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.reportForm.amountLabel}
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={amountDemanded}
                  onChange={(e) => setAmountDemanded(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E6E73]">
                  {t.reportForm.dateLabel}
                </label>
                <input
                  type="date"
                  required
                  max={todayInDhaka()}
                  value={incidentDate}
                  onChange={(e) => setIncidentDate(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3 py-2.5 text-sm text-[#1D1D1F] focus:border-[#0071E3] focus:outline-none"
                />
              </div>
            </section>

            <div>
              <label className="block text-xs font-medium text-[#6E6E73]">
                {t.reportForm.descriptionLabel}
              </label>
              <textarea
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t.reportForm.descriptionPlaceholder}
                className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6E6E73]">
                {t.reportForm.accusedLabel}
              </label>
              <textarea
                rows={2}
                value={accusedDescription}
                onChange={(e) => setAccusedDescription(e.target.value)}
                placeholder={t.reportForm.accusedPlaceholder}
                className="mt-1.5 w-full rounded-xl border border-[#D2D2D7] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-[#FBD9B8] bg-[#FFF8F0] p-4 text-sm text-[#9A3412]">
              <input
                type="checkbox"
                checked={fastTrack}
                onChange={(e) => setFastTrack(e.target.checked)}
                className="h-4 w-4 accent-[#C94A00]"
              />
              <span className="font-medium">{t.reportForm.fastTrackLabel}</span>
            </label>

            <div className="rounded-2xl border border-dashed border-[#D2D2D7] bg-[#F5F5F7] p-5">
              <label className="block text-sm font-medium text-[#1D1D1F]">
                {t.reportForm.evidenceLabel}
              </label>
              <p className="mt-0.5 text-xs text-[#6E6E73]">{t.reportForm.evidenceHint}</p>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleFileChange}
                className="mt-3 block w-full text-xs text-[#48484A] file:mr-3 file:rounded-full file:border-0 file:bg-white file:px-3.5 file:py-1.5 file:text-xs file:font-medium file:text-[#0071E3]"
              />
              <p className="mt-2.5 text-[11px] text-[#1D8348]">{t.reportForm.metadataNotice}</p>
              {files.length > 0 && (
                <ul className="mt-2.5 space-y-1 text-xs text-[#3A3A3C]">
                  {files.map((f) => (
                    <li key={f.name}>
                      • {f.name} ({(f.size / (1024 * 1024)).toFixed(2)} MB)
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row">
              <p className="text-xs text-[#86868B]">{t.reportForm.rateLimitNotice}</p>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#0071E3] px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0077ED] disabled:opacity-50 sm:w-auto"
              >
                {submitting ? t.common.loading : t.common.submit}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

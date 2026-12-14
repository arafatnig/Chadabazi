import { NextResponse } from 'next/server';
import { getCurrentSession } from '../../../lib/server/session';
import { getSupabaseServerClients } from '../../../lib/server/supabaseAdmin';
import { isValidIncidentDate } from '../../../lib/incidentDate';
import { hasMatchingSignature } from '../../../lib/fileSignature';

const ALLOWED_TYPES = new Set(['shop', 'transport', 'construction', 'street', 'other']);
// Only formats the processing service can actually sanitize are accepted.
// Audio/video/PDF containers would be stored with metadata intact, so they
// are rejected before a report row is even created.
const ALLOWED_EVIDENCE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 5;

function safeDbError(raw: string): string {
  // Log the real DB error for debugging, but only return known safe messages.
  console.error('[REPORT_INSERT_ERROR]', raw);
  if (raw.includes('Rate limit exceeded')) {
    return 'Rate limit exceeded: maximum 3 reports allowed per 24 hours.';
  }
  if (raw.includes('Account is restricted')) {
    return 'Account is restricted from submitting reports.';
  }
  if (raw.includes('Account is suspended')) {
    return 'Account is suspended.';
  }
  return 'Failed to submit report. Please try again.';
}

export async function POST(req: Request) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const { supabaseAdmin } = getSupabaseServerClients();

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('user_id, role, status')
      .eq('user_id', session.userId)
      .maybeSingle();

    if (
      !profile ||
      profile.role !== 'victim' ||
      profile.status === 'blocked' ||
      profile.status === 'pending_block_review'
    ) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
    }

    const formData = await req.formData();
    const locationId = Number(formData.get('location_id'));
    const chadabaziType = String(formData.get('chadabazi_type') || 'other');
    const amountDemanded = Number(formData.get('amount_demanded') || 0);
    const incidentDate = String(formData.get('incident_date') || '');
    const description = String(formData.get('description') || '').trim();
    const accusedDescription = String(formData.get('accused_description') || '').trim() || null;
    const fastTrack = formData.get('fast_track') === 'true';
    const files = formData.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);

    if (!locationId || !incidentDate || !description) {
      return NextResponse.json(
        { ok: false, error: 'Location, incident date, and description are required.' },
        { status: 400 }
      );
    }

    // The browser's max attribute is only cosmetic: API callers can send any value.
    if (!isValidIncidentDate(incidentDate)) {
      return NextResponse.json(
        { ok: false, error: 'Incident date must be a valid date and cannot be in the future.' },
        { status: 400 }
      );
    }

    if (
      !Number.isSafeInteger(locationId) ||
      locationId <= 0 ||
      !ALLOWED_TYPES.has(chadabaziType) ||
      !Number.isFinite(amountDemanded) ||
      amountDemanded < 0 ||
      amountDemanded > 9999999999.99 ||
      description.length > 10000 ||
      (accusedDescription?.length ?? 0) > 2000
    ) {
      return NextResponse.json({ ok: false, error: 'Invalid report details.' }, { status: 400 });
    }

    if (files.length > MAX_FILES || files.some((f) => f.size > MAX_FILE_BYTES)) {
      return NextResponse.json(
        { ok: false, error: `Attach at most ${MAX_FILES} files of up to 25 MB each.` },
        { status: 400 }
      );
    }

    for (const file of files) {
      const header = Buffer.from(await file.slice(0, 16).arrayBuffer());
      if (!hasMatchingSignature(header, file.type)) {
        return NextResponse.json(
          { ok: false, error: 'An attached file does not match its declared type.' },
          { status: 400 }
        );
      }
      const mime = file.type.split(';')[0].trim().toLowerCase();
      if (!ALLOWED_EVIDENCE_MIME.has(mime)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Only JPEG, PNG, WebP, and GIF images can be safely sanitized. ' +
              'Audio, video, and PDF files are rejected.',
          },
          { status: 400 }
        );
      }
    }

    const processorUrl = process.env.NEXT_PUBLIC_PROCESSOR_URL;

    // Evidence must be sanitised before it is stored. If the processor is not
    // configured or the session has no access token, fail closed instead of
    // storing the original bytes with their metadata intact.
    if (files.length > 0 && (!processorUrl || !session.accessToken)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Evidence processing is unavailable. Please sign in again and retry.',
        },
        { status: 503 }
      );
    }

    // 1. Insert report (DB triggers enforce 3/24h rate limit, generate case_code, and assign 2 random reviewers)
    const { data: insertedReport, error: insertErr } = await supabaseAdmin
      .from('reports')
      .insert({
        victim_id: profile.user_id,
        location_id: locationId,
        chadabazi_type: chadabaziType,
        amount_demanded: amountDemanded,
        incident_date: incidentDate,
        description,
        accused_description: accusedDescription,
        fast_track: fastTrack,
      })
      .select('report_id, case_code')
      .single();

    if (insertErr || !insertedReport) {
      return NextResponse.json(
        { ok: false, error: safeDbError(insertErr?.message || 'Unknown insert error') },
        { status: 400 }
      );
    }

    const reportId = insertedReport.report_id;
    const processorBase = processorUrl as string;
    const processorToken = session.accessToken as string;

    // 2. Process & store evidence files. Any failure discards the whole report
    // so a submission never exists with unsanitised evidence. There is no
    // direct-upload fallback: no processor, no evidence, no report.
    let rejectionMessage: string | null = null;
    for (const file of files) {
      try {
        const procForm = new FormData();
        procForm.append('report_id', reportId);
        procForm.append('file', file);
        const procRes = await fetch(`${processorBase}/api/evidence/process`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${processorToken}` },
          body: procForm,
        });
        if (!procRes.ok) {
          let detail = '';
          try {
            const body = (await procRes.json()) as { error?: string };
            if (typeof body?.error === 'string') detail = body.error;
          } catch {
            /* non-JSON error body: use a generic message below */
          }
          if ((procRes.status === 400 || procRes.status === 415) && detail) {
            rejectionMessage = detail;
          }
          throw new Error(`Processor responded with ${procRes.status}.`);
        }
      } catch (err) {
        console.error('[EVIDENCE_PROCESS_ERROR]', err);
        const { data: stored } = await supabaseAdmin
          .from('evidence')
          .select('storage_path')
          .eq('report_id', reportId);
        const paths = (stored ?? []).map((row) => row.storage_path).filter(Boolean);
        if (paths.length > 0) {
          await supabaseAdmin.storage.from('evidence-private').remove(paths);
        }
        await supabaseAdmin.from('reports').delete().eq('report_id', reportId);
        return NextResponse.json(
          {
            ok: false,
            error: rejectionMessage || 'Evidence could not be processed. Please retry.',
          },
          { status: rejectionMessage ? 400 : 503 }
        );
      }
    }

    return NextResponse.json({ ok: true, caseCode: insertedReport.case_code, reportId });
  } catch (err) {
    console.error('[SUBMIT_REPORT_ERROR]', err);
    return NextResponse.json({ ok: false, error: 'Failed to submit report.' }, { status: 500 });
  }
}

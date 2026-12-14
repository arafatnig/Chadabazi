import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getCurrentSession } from '../../../lib/server/session';
import { getSupabaseServerClients } from '../../../lib/server/supabaseAdmin';
import { isValidIncidentDate } from '../../../lib/incidentDate';
import { hasMatchingSignature } from '../../../lib/fileSignature';

const ALLOWED_TYPES = new Set(['shop', 'transport', 'construction', 'street', 'other']);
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
    const processorUrl = process.env.NEXT_PUBLIC_PROCESSOR_URL;

    // 2. Process & store evidence files
    for (const file of files) {
      let handledByProcessor = false;

      if (processorUrl && session.accessToken) {
        try {
          const procForm = new FormData();
          procForm.append('report_id', reportId);
          procForm.append('file', file);
          const procRes = await fetch(`${processorUrl}/api/evidence/process`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${session.accessToken}` },
            body: procForm,
          });
          if (procRes.ok) handledByProcessor = true;
        } catch {
          // Processing service offline — fall back to direct hash + private storage upload below
        }
      }

      if (!handledByProcessor) {
        const arrayBuf = await file.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const fileType = file.type.startsWith('image/')
          ? 'photo'
          : file.type.startsWith('audio/')
          ? 'audio'
          : file.type.startsWith('video/')
          ? 'video'
          : 'document';
        const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
        const storagePath = `${reportId}/${crypto.randomUUID()}.${ext}`;

        await supabaseAdmin.storage
          .from('evidence-private')
          .upload(storagePath, buf, {
            contentType: file.type || 'application/octet-stream',
            upsert: false,
          });

        await supabaseAdmin.from('evidence').insert({
          report_id: reportId,
          storage_path: storagePath,
          file_type: fileType,
          sha256,
          verification_note: 'Original filename discarded; SHA-256 fingerprint verified.',
        });
      }
    }

    return NextResponse.json({ ok: true, caseCode: insertedReport.case_code, reportId });
  } catch (err) {
    console.error('[SUBMIT_REPORT_ERROR]', err);
    return NextResponse.json({ ok: false, error: 'Failed to submit report.' }, { status: 500 });
  }
}

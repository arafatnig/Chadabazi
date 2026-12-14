import { NextResponse } from 'next/server';
import { getCurrentSession } from '../../../../lib/server/session';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
};

export async function GET(
  _req: Request,
  context: { params: { evidenceId: string } }
) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const evidenceId = context.params.evidenceId;
    if (!evidenceId) {
      return NextResponse.json({ error: 'Missing evidence ID.' }, { status: 400 });
    }

    const { supabaseAdmin } = getSupabaseServerClients();

    const { data: actor } = await supabaseAdmin
      .from('profiles')
      .select('user_id, role, status')
      .eq('user_id', session.userId)
      .maybeSingle();

    if (!actor || actor.status === 'blocked') {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }

    const { data: ev, error: evErr } = await supabaseAdmin
      .from('evidence')
      .select('evidence_id, report_id, storage_path, file_type')
      .eq('evidence_id', evidenceId)
      .maybeSingle();

    if (evErr || !ev) {
      return NextResponse.json({ error: 'Evidence not found.' }, { status: 404 });
    }

    const { data: report } = await supabaseAdmin
      .from('reports')
      .select('report_id, victim_id, status, fast_track')
      .eq('report_id', ev.report_id)
      .maybeSingle();

    if (!report) {
      return NextResponse.json({ error: 'Report not found.' }, { status: 404 });
    }

    // Enforce the same strict role-based isolation as RLS 003_rls_and_security.sql
    let authorized = false;
    if (actor.role === 'victim') {
      authorized = report.victim_id === actor.user_id;
    } else if (actor.role === 'evidence_reviewer') {
      const { data: assignment } = await supabaseAdmin
        .from('evidence_reviews')
        .select('review_id')
        .eq('report_id', report.report_id)
        .eq('reviewer_id', actor.user_id)
        .maybeSingle();
      authorized = Boolean(assignment);
    } else if (actor.role === 'urgency_reviewer' || actor.role === 'case_officer') {
      authorized =
        ['Valid', 'Forwarded to police', 'Under investigation', 'Closed'].includes(report.status) ||
        Boolean(report.fast_track);
    }

    if (!authorized) {
      return NextResponse.json({ error: 'Access denied for this evidence.' }, { status: 403 });
    }

    const { data: fileBlob, error: dlErr } = await supabaseAdmin.storage
      .from('evidence-private')
      .download(ev.storage_path);

    if (dlErr || !fileBlob) {
      return NextResponse.json({ error: 'Failed to load evidence file.' }, { status: 500 });
    }

    const ext = ev.storage_path.split('.').pop()?.toLowerCase() || '';
    const contentType = EXT_MIME[ext] || 'application/octet-stream';
    const arrayBuffer = await fileBlob.arrayBuffer();

    // Documents (PDFs) are not byte-validated here, so force a download.
    // Photos/audio/video still preview inline with nosniff enforced below.
    const disposition = ev.file_type === 'document' ? 'attachment' : 'inline';
    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': disposition,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[EVIDENCE_STREAM_ERROR]', err);
    return NextResponse.json({ error: 'Unable to load evidence.' }, { status: 500 });
  }
}

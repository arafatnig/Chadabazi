import { NextResponse } from 'next/server';
import { isPlaceholderEmail, maskEmail } from '../../../lib/server/authSecurity';
import { getCurrentSession } from '../../../lib/server/session';
import { getSupabaseServerClients } from '../../../lib/server/supabaseAdmin';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({
        ok: true,
        currentUser: null,
        users: [],
        reports: [],
        auditLogs: [],
      });
    }

    const { supabaseAdmin } = getSupabaseServerClients();

    const { data: me } = await supabaseAdmin
      .from('profiles')
      .select('user_id, username, pseudonym_id, role, status, strike_count, created_at')
      .eq('user_id', session.userId)
      .maybeSingle();

    if (!me || me.status === 'blocked') {
      return NextResponse.json({
        ok: true,
        currentUser: null,
        users: [],
        reports: [],
        auditLogs: [],
      });
    }

    // Fetch profiles map for pseudonym labels (never expose raw email!)
    const { data: allProfiles } = await supabaseAdmin
      .from('profiles')
      .select('user_id, username, pseudonym_id, role, status, strike_count, created_at')
      .order('created_at', { ascending: false });

    const profileMap = new Map(
      (allProfiles ?? []).map((p) => [p.user_id, p])
    );

    // Fetch reports scoped by role (matching RLS separation of duties)
    let reportsQuery = supabaseAdmin
      .from('reports')
      .select(
        `
        report_id,
        case_code,
        victim_id,
        location_id,
        chadabazi_type,
        amount_demanded,
        incident_date,
        description,
        accused_description,
        fast_track,
        status,
        created_at,
        evidence (
          evidence_id,
          file_type,
          storage_path,
          sha256,
          verification_note,
          uploaded_at
        ),
        evidence_reviews (
          review_id,
          report_id,
          reviewer_id,
          decision,
          rejection_category,
          reason,
          reviewed_at
        ),
        urgency_assessments (
          level,
          score,
          due_at,
          note,
          reviewer_id,
          created_at
        ),
        case_updates (
          update_id,
          officer_id,
          stage,
          expected_days,
          details,
          created_at
        ),
        messages (
          message_id,
          sender_id,
          body,
          created_at
        ),
        appeals (
          appeal_id,
          reason,
          status,
          created_at
        )
      `
      )
      .order('created_at', { ascending: false });

    if (me.role === 'victim') {
      reportsQuery = reportsQuery.eq('victim_id', me.user_id);
    } else if (me.role === 'urgency_reviewer') {
      reportsQuery = reportsQuery.or('status.eq.Valid,fast_track.eq.true');
    } else if (me.role === 'case_officer') {
      reportsQuery = reportsQuery.in('status', [
        'Valid',
        'Forwarded to police',
        'Under investigation',
        'Closed',
      ]);
    } else if (me.role === 'evidence_reviewer' || me.role === 'system_admin') {
      // evidence_reviewer is filtered by assignment below; system_admin has oversight.
    } else {
      // Fail closed: an unknown role must never receive unfiltered reports.
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
    }

    const { data: rawReports, error: repErr } = await reportsQuery;
    if (repErr) throw new Error(repErr.message);

    let filteredReports = rawReports ?? [];
    if (me.role === 'evidence_reviewer') {
      filteredReports = filteredReports.filter((r) =>
        (r.evidence_reviews ?? []).some((er) => er.reviewer_id === me.user_id)
      );
    }

    // Staff never receive raw victim identifiers. They see only the public
    // pseudonym; victims keep their own UUID for "my reports" comparisons.
    const staffView = me.role !== 'victim';

    const reports = filteredReports.map((r) => {
      const uaList = Array.isArray(r.urgency_assessments)
        ? r.urgency_assessments
        : r.urgency_assessments
        ? [r.urgency_assessments]
        : [];
      const ua = uaList[0] ?? null;

      const appealList = Array.isArray(r.appeals)
        ? r.appeals
        : r.appeals
        ? [r.appeals]
        : [];
      const appeal = appealList[0] ?? null;

      return {
        report_id: r.report_id,
        case_code: r.case_code,
        victim_id: staffView
          ? profileMap.get(r.victim_id)?.pseudonym_id ?? 'ANON'
          : r.victim_id,
        location_id: r.location_id,
        chadabazi_type: r.chadabazi_type,
        amount_demanded: Number(r.amount_demanded ?? 0),
        incident_date: r.incident_date,
        description: r.description,
        accused_description: r.accused_description,
        fast_track: Boolean(r.fast_track),
        status: r.status,
        created_at: r.created_at,
        evidence: (r.evidence ?? []).map((ev) => ({
          evidence_id: ev.evidence_id,
          file_type: ev.file_type,
          storage_path: ev.storage_path,
          sha256: ev.sha256,
          verification_note: ev.verification_note ?? '',
          uploaded_at: ev.uploaded_at,
        })),
        evidence_reviews: (r.evidence_reviews ?? []).map((er) => ({
          review_id: er.review_id,
          report_id: er.report_id,
          reviewer_id: er.reviewer_id,
          reviewer_label: profileMap.get(er.reviewer_id)?.pseudonym_id ?? 'REV',
          decision: er.decision,
          rejection_category: er.rejection_category,
          reason: er.reason,
          reviewed_at: er.reviewed_at,
        })),
        urgency_assessment: ua
          ? {
              level: ua.level,
              score: ua.score,
              due_at: ua.due_at,
              note: ua.note,
              reviewer_id: ua.reviewer_id,
              updated_at: ua.created_at,
            }
          : null,
        case_updates: (r.case_updates ?? [])
          .slice()
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .map((u) => ({
            update_id: u.update_id,
            officer_id: u.officer_id,
            stage: u.stage,
            expected_days: u.expected_days ?? 0,
            details: u.details,
            created_at: u.created_at,
          })),
        messages: (r.messages ?? [])
          .slice()
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
          .map((m) => {
            const senderRole = profileMap.get(m.sender_id)?.role;
            return {
              message_id: m.message_id,
              // A victim's auth UUID is identity data: expose only their
              // pseudonym to staff. Staff senders keep their own ID.
              sender_id:
                staffView && senderRole === 'victim'
                  ? profileMap.get(m.sender_id)?.pseudonym_id ?? 'ANON'
                  : m.sender_id,
              sender_role: senderRole === 'case_officer' ? 'case_officer' : 'victim',
              body: m.body,
              created_at: m.created_at,
            };
          }),
        appeal: appeal
          ? {
              appeal_id: appeal.appeal_id,
              reason: appeal.reason,
              status: appeal.status,
              created_at: appeal.created_at,
            }
          : null,
      };
    });

    // Only system_admin receives full user list & audit logs
    let users: Array<{
      user_id: string;
      username: string;
      display_name: string;
      pseudonym_id: string;
      role: string;
      status: string;
      strike_count: number;
      created_at: string;
      mfa_email_masked?: string;
      mfa_configured?: boolean;
    }> = [];
    let auditLogs: Array<{
      log_id: string;
      actor_id: string;
      actor_label: string;
      action: string;
      entity: string;
      entity_id: string;
      created_at: string;
    }> = [];

    if (me.role === 'system_admin') {
      // Auth emails are never stored in profiles. Only the administrator sees
      // a masked hint so they can tell which staff accounts can receive 2FA codes.
      const mfaInfo = new Map<string, { masked: string; configured: boolean }>();
      try {
        const { data: authUsers } = await supabaseAdmin.auth.admin.listUsers({
          page: 1,
          perPage: 1000,
        });
        for (const u of authUsers?.users ?? []) {
          if (u.email) {
            const placeholder = isPlaceholderEmail(u.email);
            mfaInfo.set(u.id, {
              masked: placeholder ? '' : maskEmail(u.email),
              configured: !placeholder,
            });
          }
        }
      } catch (err) {
        console.error('[DATA_MFA_INFO_ERROR]', err);
      }

      // The staff directory must never list victim accounts: their usernames
      // and pseudonyms are identity data and are not needed for administration.
      users = (allProfiles ?? [])
        .filter((p) => p.role !== 'victim')
        .map((p) => ({
          user_id: p.user_id,
          username: p.username ?? p.pseudonym_id,
          display_name: p.pseudonym_id,
          pseudonym_id: p.pseudonym_id,
          role: p.role,
          status: p.status,
          strike_count: p.strike_count,
          created_at: p.created_at,
          mfa_email_masked: mfaInfo.get(p.user_id)?.masked ?? '',
          mfa_configured: mfaInfo.get(p.user_id)?.configured ?? false,
        }));

      const { data: logs } = await supabaseAdmin
        .from('audit_logs')
        .select('log_id, actor_id, action, entity, entity_id, created_at')
        .order('created_at', { ascending: false })
        .limit(200);

      auditLogs = (logs ?? []).map((l) => ({
        log_id: l.log_id,
        actor_id: l.actor_id,
        actor_label: profileMap.get(l.actor_id)?.pseudonym_id ?? 'STAFF',
        action: l.action,
        entity: l.entity,
        entity_id: l.entity_id,
        created_at: l.created_at,
      }));
    }

    return NextResponse.json({
      ok: true,
      currentUser: {
        user_id: me.user_id,
        username: me.username ?? me.pseudonym_id,
        display_name: me.pseudonym_id,
        pseudonym_id: me.pseudonym_id,
        role: me.role,
        status: me.status,
        strike_count: me.strike_count,
        created_at: me.created_at,
      },
      users,
      reports,
      auditLogs,
    });
  } catch (err) {
    console.error('[DATA_BOOTSTRAP_ERROR]', err);
    return NextResponse.json({ ok: false, error: 'Failed to load data.' }, { status: 500 });
  }
}

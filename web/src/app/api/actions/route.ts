import { NextResponse } from 'next/server';
import { calculateUrgencyDueAt, type UrgencyLevel } from '../../../lib/caseLifecycle';
import {
  isDisposableEmail,
  isPlaceholderEmail,
  isValidEmailFormat,
  normalizeEmail,
  verifyEmailDomainHasMx,
} from '../../../lib/server/authSecurity';
import { getCurrentSession } from '../../../lib/server/session';
import { getSupabaseServerClients } from '../../../lib/server/supabaseAdmin';

type AdminClient = ReturnType<typeof getSupabaseServerClients>['supabaseAdmin'];
type Actor = { user_id: string; role: string };

const STAFF_ROLES = new Set(['evidence_reviewer', 'urgency_reviewer', 'case_officer', 'system_admin']);
const URGENCY_LEVELS = new Set<UrgencyLevel>(['Critical', 'High', 'Medium', 'Low']);

function dbError(context: string, error: unknown) {
  console.error(`[${context}]`, error);
  return NextResponse.json(
    { ok: false, error: 'The action could not be completed. Please try again.' },
    { status: 400 }
  );
}

// The API uses the service-role client, so RLS is bypassed: mirror the read
// scoping from /api/data before allowing a message on a report.
async function canAccessReport(admin: AdminClient, actor: Actor, reportId: string): Promise<boolean> {
  const { data: report } = await admin
    .from('reports')
    .select('report_id, victim_id, status, fast_track, evidence_reviews ( reviewer_id )')
    .eq('report_id', reportId)
    .maybeSingle();
  if (!report) return false;

  switch (actor.role) {
    case 'victim':
      return report.victim_id === actor.user_id;
    case 'case_officer':
      return ['Valid', 'Forwarded to police', 'Under investigation', 'Closed'].includes(
        report.status
      );
    case 'urgency_reviewer':
      return report.status === 'Valid' || report.fast_track === true;
    case 'evidence_reviewer': {
      const reviews = Array.isArray(report.evidence_reviews)
        ? report.evidence_reviews
        : report.evidence_reviews
        ? [report.evidence_reviews]
        : [];
      return reviews.some(
        (review: { reviewer_id: string }) => review.reviewer_id === actor.user_id
      );
    }
    case 'system_admin':
      return true;
    default:
      return false;
  }
}

export async function POST(req: Request) {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const type = typeof body?.type === 'string' ? body.type : '';

    const { supabaseAuth, supabaseAdmin } = getSupabaseServerClients();
    const { data: actor } = await supabaseAdmin
      .from('profiles')
      .select('user_id, role, status')
      .eq('user_id', session.userId)
      .maybeSingle();

    if (!actor || actor.status === 'blocked') {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
    }

    switch (type) {
      case 'appeal': {
        const reportId = String(body.reportId || '');
        const reason = String(body.reason || '').trim();
        if (reason.length < 10) {
          return NextResponse.json(
            { ok: false, error: 'Appeal reason must be at least 10 characters.' },
            { status: 400 }
          );
        }
        const { data: rep } = await supabaseAdmin
          .from('reports')
          .select('report_id, victim_id, status')
          .eq('report_id', reportId)
          .maybeSingle();
        if (!rep || rep.victim_id !== actor.user_id || rep.status !== 'Rejected') {
          return NextResponse.json({ ok: false, error: 'Cannot appeal this report.' }, { status: 400 });
        }
        const { error } = await supabaseAdmin
          .from('appeals')
          .insert({ report_id: reportId, reason, status: 'pending' });
        if (error) return dbError('ACTION_DB_ERROR', error);
        return NextResponse.json({ ok: true });
      }

      case 'message': {
        const reportId = String(body.reportId || '');
        const msgBody = String(body.body || '').trim();
        if (!msgBody) return NextResponse.json({ ok: false, error: 'Empty message.' }, { status: 400 });

        if (!(await canAccessReport(supabaseAdmin, actor, reportId))) {
          return NextResponse.json({ ok: false, error: 'Cannot message this report.' }, { status: 403 });
        }

        const { error } = await supabaseAdmin.from('messages').insert({
          report_id: reportId,
          sender_id: actor.user_id,
          body: msgBody,
        });
        if (error) return dbError('ACTION_DB_ERROR', error);

        if (actor.role === 'case_officer') {
          await supabaseAdmin.from('audit_logs').insert({
            actor_id: actor.user_id,
            action: 'CASE_MESSAGE_SENT',
            entity: 'message',
            entity_id: reportId,
          });
        }
        return NextResponse.json({ ok: true });
      }

      case 'evidence_review': {
        if (actor.role !== 'evidence_reviewer') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const reportId = String(body.reportId || '');
        const decision = body.decision === 'valid' ? 'valid' : 'rejected';
        const rejectionCategory = decision === 'rejected' ? body.rejectionCategory : null;
        const reason = decision === 'rejected' ? String(body.reason || '').trim() : null;

        const { error } = await supabaseAdmin
          .from('evidence_reviews')
          .update({
            decision,
            rejection_category: rejectionCategory,
            reason,
            reviewed_at: new Date().toISOString(),
          })
          .eq('report_id', reportId)
          .eq('reviewer_id', actor.user_id)
          .eq('decision', 'pending');

        if (error) return dbError('ACTION_DB_ERROR', error);

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: decision === 'valid' ? 'EVIDENCE_REVIEW_VALID' : 'EVIDENCE_REVIEW_REJECTED',
          entity: 'evidence_review',
          entity_id: reportId,
        });
        return NextResponse.json({ ok: true });
      }

      case 'urgency': {
        if (actor.role !== 'urgency_reviewer') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const reportId = String(body.reportId || '');
        if (!(await canAccessReport(supabaseAdmin, actor, reportId))) {
          return NextResponse.json({ ok: false, error: 'Cannot access this report.' }, { status: 403 });
        }
        const level = body.level as UrgencyLevel;
        const score = Number(body.score || 50);
        const note = String(body.note || '').trim() || null;
        if (!URGENCY_LEVELS.has(level) || !Number.isFinite(score) || score < 0 || score > 100) {
          return NextResponse.json({ ok: false, error: 'Invalid urgency assessment.' }, { status: 400 });
        }
        const dueAt = calculateUrgencyDueAt(level);

        const { error } = await supabaseAdmin.from('urgency_assessments').upsert(
          {
            report_id: reportId,
            reviewer_id: actor.user_id,
            level,
            score,
            due_at: dueAt,
            note,
          },
          { onConflict: 'report_id' }
        );
        if (error) return dbError('ACTION_DB_ERROR', error);

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: `URGENCY_ASSIGNED (${level})`,
          entity: 'urgency_assessment',
          entity_id: reportId,
        });
        return NextResponse.json({ ok: true });
      }

      case 'police_update': {
        if (actor.role !== 'case_officer') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const reportId = String(body.reportId || '');
        if (!(await canAccessReport(supabaseAdmin, actor, reportId))) {
          return NextResponse.json({ ok: false, error: 'Cannot access this report.' }, { status: 403 });
        }
        const stage = String(body.stage || '').trim();
        const expectedDays = Number(body.expectedDays ?? 0);
        const nextStatus = String(body.nextStatus || '');
        const details = String(body.details || '').trim();

        const { error: statusErr } = await supabaseAdmin
          .from('reports')
          .update({ status: nextStatus })
          .eq('report_id', reportId);

        if (statusErr) return dbError('POLICE_STATUS_ERROR', statusErr);

        const { error: updErr } = await supabaseAdmin.from('case_updates').insert({
          report_id: reportId,
          officer_id: actor.user_id,
          stage,
          expected_days: expectedDays,
          details,
        });
        if (updErr) return dbError('POLICE_UPDATE_ERROR', updErr);

        const action =
          nextStatus === 'Forwarded to police'
            ? 'CASE_FORWARDED_TO_POLICE'
            : nextStatus === 'Closed'
            ? 'CASE_CLOSED'
            : 'POLICE_UPDATE_POSTED';

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action,
          entity: 'case_update',
          entity_id: reportId,
        });
        return NextResponse.json({ ok: true });
      }

      case 'resolve_appeal': {
        if (actor.role !== 'system_admin') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const reportId = String(body.reportId || '');
        const decision = body.decision === 'accepted' ? 'accepted' : 'rejected';

        const { error } = await supabaseAdmin
          .from('appeals')
          .update({ status: decision })
          .eq('report_id', reportId);
        if (error) return dbError('ACTION_DB_ERROR', error);

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: decision === 'accepted' ? 'APPEAL_ACCEPTED_REOPENED' : 'APPEAL_REJECTED',
          entity: 'appeal',
          entity_id: reportId,
        });
        return NextResponse.json({ ok: true });
      }

      case 'block_user': {
        if (actor.role !== 'system_admin') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const targetUserId = String(body.targetUserId || '');
        const { error } = await supabaseAdmin
          .from('profiles')
          .update({ status: 'blocked' })
          .eq('user_id', targetUserId);
        if (error) return dbError('ACTION_DB_ERROR', error);

        await supabaseAdmin
          .from('identity_hashes')
          .update({ blocked: true })
          .eq('user_id', targetUserId);

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: 'USER_PERMANENTLY_BLOCKED',
          entity: 'profile',
          entity_id: targetUserId,
        });
        return NextResponse.json({ ok: true });
      }

      case 'create_staff': {
        if (actor.role !== 'system_admin') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const cleanUser = String(body.username || '').trim().toLowerCase();
        const password = String(body.password || '').trim();
        const role = String(body.role || 'evidence_reviewer');
        const email = normalizeEmail(String(body.email || ''));

        if (!STAFF_ROLES.has(role)) {
          return NextResponse.json({ ok: false, error: 'Invalid staff role.' }, { status: 400 });
        }
        if (!cleanUser || password.length < 8) {
          return NextResponse.json(
            { ok: false, error: 'Username and password (min 8 chars) are required.' },
            { status: 400 }
          );
        }
        // Staff sign-in requires this address for the second-factor OTP.
        if (
          !isValidEmailFormat(email) ||
          isDisposableEmail(email) ||
          isPlaceholderEmail(email)
        ) {
          return NextResponse.json(
            { ok: false, error: 'A valid, permanent email address is required for staff sign-in.' },
            { status: 400 }
          );
        }
        if (!(await verifyEmailDomainHasMx(email))) {
          return NextResponse.json(
            { ok: false, error: 'That email domain cannot receive mail. Please use another address.' },
            { status: 400 }
          );
        }

        const { data: taken } = await supabaseAdmin
          .from('profiles')
          .select('user_id')
          .eq('username', cleanUser)
          .maybeSingle();
        if (taken) {
          return NextResponse.json({ ok: false, error: 'Username already taken.' }, { status: 409 });
        }

        const prefixMap: Record<string, string> = {
          evidence_reviewer: 'REV',
          urgency_reviewer: 'URG',
          case_officer: 'OFF',
          system_admin: 'ADM',
        };
        const { count } = await supabaseAdmin
          .from('profiles')
          .select('user_id', { count: 'exact', head: true })
          .eq('role', role);
        const staffCode = `${prefixMap[role] ?? 'STF'}-${String((count ?? 0) + 1).padStart(2, '0')}`;

        const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });
        if (authErr || !createdAuth?.user) {
          if (authErr && /already|registered|exists/i.test(authErr.message)) {
            return NextResponse.json(
              { ok: false, error: 'That email is already in use.' },
              { status: 409 }
            );
          }
          return dbError('CREATE_STAFF_AUTH_ERROR', authErr ?? 'No auth user returned');
        }

        const { error: profErr } = await supabaseAdmin.from('profiles').insert({
          user_id: createdAuth.user.id,
          username: cleanUser,
          pseudonym_id: staffCode,
          role,
          status: 'active',
          strike_count: 0,
        });
        if (profErr) {
          // Do not leave an orphaned Auth user without a profile.
          await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id);
          return dbError('CREATE_STAFF_PROFILE_ERROR', profErr);
        }

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: 'STAFF_ACCOUNT_CREATED',
          entity: 'profile',
          entity_id: `${staffCode} (${cleanUser})`,
        });
        return NextResponse.json({ ok: true });
      }

      case 'update_role': {
        if (actor.role !== 'system_admin') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const targetUserId = String(body.targetUserId || '');
        const newRole = String(body.newRole || '');
        if (!STAFF_ROLES.has(newRole)) {
          return NextResponse.json({ ok: false, error: 'Invalid staff role.' }, { status: 400 });
        }

        const { data: target } = await supabaseAdmin
          .from('profiles')
          .select('role, session_version')
          .eq('user_id', targetUserId)
          .maybeSingle();
        if (!target) {
          return NextResponse.json({ ok: false, error: 'User not found.' }, { status: 404 });
        }

        const updates: { role: string; session_version?: number } = { role: newRole };
        if (target.role !== newRole) {
          // Force a fresh sign-in so the new role is covered by the 2FA flow.
          updates.session_version = (target.session_version ?? 0) + 1;
        }

        const { error } = await supabaseAdmin
          .from('profiles')
          .update(updates)
          .eq('user_id', targetUserId);
        if (error) return dbError('ACTION_DB_ERROR', error);

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: `STAFF_ROLE_UPDATED (${newRole})`,
          entity: 'profile',
          entity_id: targetUserId,
        });
        return NextResponse.json({ ok: true });
      }

      case 'update_staff_email': {
        if (actor.role !== 'system_admin') {
          return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
        }
        const targetUserId = String(body.targetUserId || '');
        const email = normalizeEmail(String(body.email || ''));
        if (
          !isValidEmailFormat(email) ||
          isDisposableEmail(email) ||
          isPlaceholderEmail(email)
        ) {
          return NextResponse.json(
            { ok: false, error: 'A valid, permanent email address is required.' },
            { status: 400 }
          );
        }

        const { data: target } = await supabaseAdmin
          .from('profiles')
          .select('user_id, role')
          .eq('user_id', targetUserId)
          .maybeSingle();
        if (!target || target.role === 'victim') {
          return NextResponse.json({ ok: false, error: 'Staff member not found.' }, { status: 404 });
        }

        if (!(await verifyEmailDomainHasMx(email))) {
          return NextResponse.json(
            { ok: false, error: 'That email domain cannot receive mail. Please use another address.' },
            { status: 400 }
          );
        }

        const { error } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
          email,
          email_confirm: true,
        });
        if (error) {
          if (/already|registered|exists/i.test(error.message)) {
            return NextResponse.json(
              { ok: false, error: 'That email is already in use.' },
              { status: 409 }
            );
          }
          return dbError('UPDATE_STAFF_EMAIL_ERROR', error);
        }

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: 'STAFF_MFA_EMAIL_UPDATED',
          entity: 'profile',
          entity_id: targetUserId,
        });
        return NextResponse.json({ ok: true });
      }

      case 'verify_admin_password': {
        if (actor.role !== 'system_admin') {
          return NextResponse.json({ ok: false }, { status: 403 });
        }
        const password = String(body.password || '');
        const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(actor.user_id);
        const email = authUser?.user?.email;
        if (!email) return NextResponse.json({ ok: false });

        const { error } = await supabaseAuth.auth.signInWithPassword({ email, password });
        return NextResponse.json({ ok: !error });
      }

      default:
        return NextResponse.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
    }
  } catch (err) {
    console.error('[ACTION_ERROR]', err);
    return NextResponse.json({ ok: false, error: 'Action failed.' }, { status: 500 });
  }
}

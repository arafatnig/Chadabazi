import { NextResponse } from 'next/server';
import { calculateUrgencyDueAt, type UrgencyLevel } from '../../../lib/caseLifecycle';
import { getCurrentSession } from '../../../lib/server/session';
import { getSupabaseServerClients } from '../../../lib/server/supabaseAdmin';

export async function POST(req: Request) {
  try {
    const session = getCurrentSession();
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
        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
        return NextResponse.json({ ok: true });
      }

      case 'message': {
        const reportId = String(body.reportId || '');
        const msgBody = String(body.body || '').trim();
        if (!msgBody) return NextResponse.json({ ok: false, error: 'Empty message.' }, { status: 400 });

        const { error } = await supabaseAdmin.from('messages').insert({
          report_id: reportId,
          sender_id: actor.user_id,
          body: msgBody,
        });
        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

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

        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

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
        const level = body.level as UrgencyLevel;
        const score = Number(body.score || 50);
        const note = String(body.note || '').trim() || null;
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
        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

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
        const stage = String(body.stage || '').trim();
        const expectedDays = Number(body.expectedDays ?? 0);
        const nextStatus = String(body.nextStatus || '');
        const details = String(body.details || '').trim();

        const { error: statusErr } = await supabaseAdmin
          .from('reports')
          .update({ status: nextStatus })
          .eq('report_id', reportId);

        if (statusErr) {
          return NextResponse.json({ ok: false, error: statusErr.message }, { status: 400 });
        }

        const { error: updErr } = await supabaseAdmin.from('case_updates').insert({
          report_id: reportId,
          officer_id: actor.user_id,
          stage,
          expected_days: expectedDays,
          details,
        });
        if (updErr) return NextResponse.json({ ok: false, error: updErr.message }, { status: 400 });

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
        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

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
        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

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

        if (!cleanUser || password.length < 6) {
          return NextResponse.json(
            { ok: false, error: 'Username and password (min 6 chars) are required.' },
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
          email: `${cleanUser}@staff.chadabazi.local`,
          password,
          email_confirm: true,
        });
        if (authErr || !createdAuth?.user) {
          return NextResponse.json(
            { ok: false, error: authErr?.message || 'Failed to create staff auth user.' },
            { status: 400 }
          );
        }

        const { error: profErr } = await supabaseAdmin.from('profiles').insert({
          user_id: createdAuth.user.id,
          username: cleanUser,
          pseudonym_id: staffCode,
          role,
          status: 'active',
          strike_count: 0,
        });
        if (profErr) return NextResponse.json({ ok: false, error: profErr.message }, { status: 400 });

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
        const { error } = await supabaseAdmin
          .from('profiles')
          .update({ role: newRole })
          .eq('user_id', targetUserId);
        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });

        await supabaseAdmin.from('audit_logs').insert({
          actor_id: actor.user_id,
          action: `STAFF_ROLE_UPDATED (${newRole})`,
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

import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  checkSimpleRateLimit,
  clientIpHash,
  isDisposableEmail,
  isPlaceholderEmail,
  isValidEmailFormat,
  maskEmail,
  normalizeEmail,
  verifyEmailDomainHasMx,
} from '../../../../../lib/server/authSecurity';
import { getSupabaseServerClients } from '../../../../../lib/server/supabaseAdmin';
import { MFA_COOKIE_NAME, verifyMfaToken } from '../../../../../lib/server/session';

// Legacy staff accounts were created with unroutable @*.local addresses. After
// a correct password they may bind a real email here; the code sent to that
// address must be verified before a session is issued.
export async function POST(req: Request) {
  try {
    const pending = verifyMfaToken(cookies().get(MFA_COOKIE_NAME)?.value);
    if (!pending) {
      return NextResponse.json(
        { ok: false, error: 'Your verification session expired. Please sign in again.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    const email = normalizeEmail(typeof body?.email === 'string' ? body.email : '');

    if (!isValidEmailFormat(email) || isDisposableEmail(email) || isPlaceholderEmail(email)) {
      return NextResponse.json(
        { ok: false, error: 'Please enter a valid, permanent email address.' },
        { status: 400 }
      );
    }

    const { supabaseAuth, supabaseAdmin } = getSupabaseServerClients();

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('user_id, role, status, session_version')
      .eq('user_id', pending.userId)
      .maybeSingle();

    if (
      !profile ||
      profile.role === 'victim' ||
      profile.status === 'blocked' ||
      (profile.session_version ?? 0) !== pending.version
    ) {
      return NextResponse.json(
        { ok: false, error: 'Your verification session expired. Please sign in again.' },
        { status: 401 }
      );
    }

    const ipRate = await checkSimpleRateLimit(
      `mfa-enroll-ip:${clientIpHash(req)}`,
      10,
      15 * 60 * 1000
    );
    if (!ipRate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many verification codes requested. Please try again later.' },
        { status: 429 }
      );
    }

    const sendRate = await checkSimpleRateLimit(
      `mfa-enroll:${profile.user_id}`,
      5,
      15 * 60 * 1000
    );
    if (!sendRate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many verification codes requested. Please try again later.' },
        { status: 429 }
      );
    }

    const { data: authUserData } = await supabaseAdmin.auth.admin.getUserById(profile.user_id);
    const oldEmail = authUserData?.user?.email;
    if (!oldEmail || !isPlaceholderEmail(oldEmail)) {
      return NextResponse.json(
        { ok: false, error: 'Two-factor email is already configured. Please sign in again.' },
        { status: 400 }
      );
    }

    const hasMx = await verifyEmailDomainHasMx(email);
    if (!hasMx) {
      return NextResponse.json(
        { ok: false, error: 'That email domain cannot receive mail. Please use another address.' },
        { status: 400 }
      );
    }

    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(profile.user_id, {
      email,
      email_confirm: true,
    });
    if (updateErr) {
      console.error('[MFA_ENROLL_EMAIL_ERROR]', updateErr.message);
      return NextResponse.json(
        { ok: false, error: 'That email cannot be used. Please try another address.' },
        { status: 409 }
      );
    }

    const { error: otpError } = await supabaseAuth.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (otpError) {
      console.error('[MFA_ENROLL_OTP_ERROR]', otpError.message);
      // Do not leave the account pointing at an address that never received a code.
      await supabaseAdmin.auth.admin.updateUserById(profile.user_id, {
        email: oldEmail,
        email_confirm: true,
      });
      return NextResponse.json(
        { ok: false, error: 'Unable to send a verification code. Please try again.' },
        { status: 503 }
      );
    }

    await supabaseAdmin.from('audit_logs').insert({
      actor_id: profile.user_id,
      action: 'STAFF_MFA_EMAIL_ENROLLED',
      entity: 'profile',
      entity_id: profile.user_id,
    });

    return NextResponse.json({ ok: true, emailHint: maskEmail(email) });
  } catch (err) {
    console.error('[MFA_ENROLL_ERROR]', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to set up two-factor verification right now.' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  checkOtpRateLimit,
  clearOtpFailures,
  hashEmailForRegistry,
  isPlaceholderEmail,
  recordOtpFailure,
} from '../../../../lib/server/authSecurity';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';
import {
  MFA_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  mfaCookieOptions,
  sessionCookieOptions,
  signSessionToken,
  verifyMfaToken,
} from '../../../../lib/server/session';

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
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!/^\d{6,8}$/.test(code)) {
      return NextResponse.json(
        { ok: false, error: 'Please enter the verification code from your email.' },
        { status: 400 }
      );
    }

    const { supabaseAuth, supabaseAdmin } = getSupabaseServerClients();

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select(
        'user_id, username, pseudonym_id, role, status, strike_count, created_at, session_version'
      )
      .eq('user_id', pending.userId)
      .maybeSingle();

    if (
      !profile ||
      profile.role === 'victim' ||
      profile.status === 'blocked' ||
      (profile.session_version ?? 0) !== pending.version
    ) {
      const res = NextResponse.json(
        { ok: false, error: 'Your verification session expired. Please sign in again.' },
        { status: 401 }
      );
      res.cookies.set(MFA_COOKIE_NAME, '', mfaCookieOptions(0));
      return res;
    }

    const { data: authUserData } = await supabaseAdmin.auth.admin.getUserById(profile.user_id);
    const email = authUserData?.user?.email;
    if (!email || isPlaceholderEmail(email)) {
      return NextResponse.json(
        { ok: false, error: 'No verification email is configured for this account.' },
        { status: 409 }
      );
    }

    const emailHash = hashEmailForRegistry(email);
    const rate = await checkOtpRateLimit(emailHash);
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many failed attempts. Verification is locked for 15 minutes.' },
        { status: 429 }
      );
    }

    let { data: verifyData, error: verifyError } = await supabaseAuth.auth.verifyOtp({
      email,
      token: code,
      type: 'email',
    });

    if (verifyError || !verifyData?.user) {
      const signupAttempt = await supabaseAuth.auth.verifyOtp({
        email,
        token: code,
        type: 'signup',
      });
      if (!signupAttempt.error && signupAttempt.data?.user) {
        verifyData = signupAttempt.data;
        verifyError = null;
      } else {
        console.error('[VERIFY_2FA_SUPABASE_ERROR]', verifyError?.message, signupAttempt.error?.message);
      }
    }

    if (verifyError || !verifyData?.user) {
      const failure = await recordOtpFailure(emailHash);
      return NextResponse.json(
        {
          ok: false,
          error: failure.locked
            ? 'Too many failed attempts. Verification is locked for 15 minutes.'
            : 'Incorrect or expired verification code.',
        },
        { status: failure.locked ? 429 : 401 }
      );
    }

    await clearOtpFailures(emailHash);

    const token = signSessionToken({
      userId: profile.user_id,
      accessToken: verifyData.session?.access_token,
      version: profile.session_version ?? 0,
    });

    const res = NextResponse.json({
      ok: true,
      user: {
        user_id: profile.user_id,
        username: profile.username,
        pseudonym_id: profile.pseudonym_id,
        role: profile.role,
        status: profile.status,
        strike_count: profile.strike_count,
        created_at: profile.created_at,
      },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
    res.cookies.set(MFA_COOKIE_NAME, '', mfaCookieOptions(0));
    return res;
  } catch (err) {
    console.error('[VERIFY_2FA_ERROR]', err);
    return NextResponse.json(
      { ok: false, error: 'Verification failed. Please try again.' },
      { status: 500 }
    );
  }
}

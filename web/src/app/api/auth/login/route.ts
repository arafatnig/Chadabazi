import { NextResponse } from 'next/server';
import {
  checkOtpRateLimit,
  checkSimpleRateLimit,
  clientIpHash,
  hashEmailForRegistry,
  isPlaceholderEmail,
  maskEmail,
} from '../../../../lib/server/authSecurity';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';
import {
  MFA_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  mfaCookieOptions,
  sessionCookieOptions,
  signMfaToken,
  signSessionToken,
} from '../../../../lib/server/session';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      return NextResponse.json(
        { ok: false, error: 'Username and password are required.' },
        { status: 400 }
      );
    }

    // Bound online password guessing (per client IP + username).
    const rate = await checkSimpleRateLimit(
      `login:${clientIpHash(req)}:${username}`,
      10,
      15 * 60 * 1000
    );
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many sign-in attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const { supabaseAuth, supabaseAdmin } = getSupabaseServerClients();

    // 1. Find profile by username
    const { data: profile, error: profErr } = await supabaseAdmin
      .from('profiles')
      .select('user_id, username, pseudonym_id, role, status, strike_count, created_at, session_version')
      .eq('username', username)
      .maybeSingle();

    if (profErr || !profile) {
      return NextResponse.json(
        { ok: false, error: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    if (profile.status === 'blocked') {
      // Same response as a bad password: do not confirm that the account exists.
      return NextResponse.json(
        { ok: false, error: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    // 2. Look up user's email in Supabase Auth (server-only) and verify password
    const { data: authUserData, error: authUserErr } = await supabaseAdmin.auth.admin.getUserById(
      profile.user_id
    );

    const email = authUserData?.user?.email;
    if (authUserErr || !email) {
      return NextResponse.json(
        { ok: false, error: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    const { data: signInData, error: signInErr } = await supabaseAuth.auth.signInWithPassword({
      email,
      password,
    });

    if (signInErr || !signInData.session) {
      return NextResponse.json(
        { ok: false, error: 'Invalid username or password.' },
        { status: 401 }
      );
    }

    // Staff accounts must complete a second factor (email OTP) before a
    // session is issued. Victims keep the single-step password sign-in.
    if (profile.role !== 'victim') {
      const version = profile.session_version ?? 0;

      // Legacy staff accounts may still carry an unroutable @*.local address.
      // They must enroll a real email before any code can be delivered.
      if (isPlaceholderEmail(email)) {
        const pending = signMfaToken(profile.user_id, version);
        const res = NextResponse.json({ ok: true, mfaEnrollmentRequired: true });
        res.cookies.set(MFA_COOKIE_NAME, pending, mfaCookieOptions());
        return res;
      }

      const emailHash = hashEmailForRegistry(email);
      const lock = await checkOtpRateLimit(emailHash);
      if (!lock.allowed) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Too many failed attempts. Verification is locked for 15 minutes.',
          },
          { status: 429 }
        );
      }

      const sendRate = await checkSimpleRateLimit(
        `mfa-send:${profile.user_id}`,
        5,
        15 * 60 * 1000
      );
      if (!sendRate.allowed) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Too many verification codes requested. Please try again later.',
          },
          { status: 429 }
        );
      }

      const { error: otpError } = await supabaseAuth.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });
      if (otpError) {
        console.error('[MFA_OTP_SEND_ERROR]', otpError.message);
        return NextResponse.json(
          { ok: false, error: 'Unable to send a verification code. Please try again.' },
          { status: 503 }
        );
      }

      const pending = signMfaToken(profile.user_id, version);
      const res = NextResponse.json({
        ok: true,
        mfaRequired: true,
        emailHint: maskEmail(email),
      });
      res.cookies.set(MFA_COOKIE_NAME, pending, mfaCookieOptions());
      return res;
    }

    const token = signSessionToken({
      userId: profile.user_id,
      accessToken: signInData.session.access_token,
      version: profile.session_version,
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
    return res;
  } catch (err) {
    console.error('[LOGIN_ERROR]', err);
    return NextResponse.json({ ok: false, error: 'Sign in failed.' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import {
  checkOtpRateLimit,
  clearOtpFailures,
  generatePseudonymId,
  hashEmailForRegistry,
  isDisposableEmail,
  isValidEmailFormat,
  normalizeEmail,
  recordOtpFailure,
} from '../../../../lib/server/authSecurity';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';
import {
  SESSION_COOKIE_NAME,
  SETUP_COOKIE_NAME,
  sessionCookieOptions,
  setupCookieOptions,
  signSessionToken,
  signSetupToken,
} from '../../../../lib/server/session';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const rawEmail = typeof body?.email === 'string' ? body.email : '';
    const rawCode = typeof body?.code === 'string' ? body.code.trim() : '';
    const email = normalizeEmail(rawEmail);

    if (!isValidEmailFormat(email) || isDisposableEmail(email)) {
      return NextResponse.json(
        { ok: false, error: 'Invalid or disposable email address.' },
        { status: 400 }
      );
    }

    if (!/^\d{6,8}$/.test(rawCode)) {
      return NextResponse.json(
        { ok: false, error: 'Please enter the verification code from your email.' },
        { status: 400 }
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

    const { supabaseAuth, supabaseAdmin } = getSupabaseServerClients();

    // 1. Verify OTP with Supabase Auth (try 'email' first, then 'signup' for first-time unconfirmed users)
    let { data: verifyData, error: verifyError } = await supabaseAuth.auth.verifyOtp({
      email,
      token: rawCode,
      type: 'email',
    });

    if (verifyError || !verifyData?.user) {
      const signupAttempt = await supabaseAuth.auth.verifyOtp({
        email,
        token: rawCode,
        type: 'signup',
      });
      if (!signupAttempt.error && signupAttempt.data?.user) {
        verifyData = signupAttempt.data;
        verifyError = null;
      } else {
        console.error('[VERIFY_OTP_SUPABASE_ERROR]', verifyError?.message, signupAttempt.error?.message);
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
    const authUserId = verifyData.user.id;

    // 2. Ensure anonymous profile exists (no raw email stored in profiles!)
    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('user_id, username, pseudonym_id, role, status, strike_count, created_at, session_version')
      .eq('user_id', authUserId)
      .maybeSingle();

    let profile = existingProfile;

    if (!profile) {
      const { data: insertedProfile, error: profileErr } = await supabaseAdmin
        .from('profiles')
        .insert({
          user_id: authUserId,
          pseudonym_id: generatePseudonymId(),
          role: 'victim',
          status: 'active',
          strike_count: 0,
        })
        .select('user_id, username, pseudonym_id, role, status, strike_count, created_at, session_version')
        .single();

      if (profileErr || !insertedProfile) {
        throw new Error(profileErr?.message || 'Failed to create anonymous profile.');
      }
      profile = insertedProfile;

      // Store only the HMAC-SHA256 email hash in private identity_hashes table
      await supabaseAdmin
        .from('identity_hashes')
        .upsert(
          { user_id: authUserId, email_hash: emailHash, blocked: false },
          { onConflict: 'user_id' }
        );
    }

    if (profile.status === 'blocked') {
      return NextResponse.json(
        { ok: false, error: 'Verification failed.' },
        { status: 401 }
      );
    }

    // Staff must complete password + email second factor. This passwordless
    // victim flow must never issue a session for a staff account.
    if (profile.role !== 'victim') {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Staff accounts must sign in with username, password, and email verification.',
        },
        { status: 403 }
      );
    }

    const res = NextResponse.json({
      ok: true,
      needsCredentials: !profile.username,
      user: {
        user_id: profile.user_id,
        username: profile.username ?? null,
        pseudonym_id: profile.pseudonym_id,
        role: profile.role,
        status: profile.status,
        strike_count: profile.strike_count,
        created_at: profile.created_at,
      },
    });

    if (profile.username) {
      const token = signSessionToken({
        userId: profile.user_id,
        accessToken: verifyData.session?.access_token,
        version: profile.session_version,
      });
      res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
    } else {
      // First-time setup: only this short-lived cookie may authorize credential setup.
      res.cookies.set(SETUP_COOKIE_NAME, signSetupToken(profile.user_id), setupCookieOptions());
    }

    return res;
  } catch (err) {
    console.error('[VERIFY_OTP_ERROR]', err);
    return NextResponse.json(
      { ok: false, error: 'Verification failed. Please try again.' },
      { status: 500 }
    );
  }
}

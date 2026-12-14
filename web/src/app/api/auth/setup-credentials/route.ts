import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';
import {
  SESSION_COOKIE_NAME,
  SETUP_COOKIE_NAME,
  sessionCookieOptions,
  signSessionToken,
  verifySetupToken,
} from '../../../../lib/server/session';

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,24}$/;

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
    const rawUsername = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!userId) {
      return NextResponse.json({ ok: false, error: 'Missing user session.' }, { status: 400 });
    }

    // The userId comes from the client; only a short-lived token issued by
    // /api/auth/verify-otp may authorize setting credentials for that user.
    const setup = verifySetupToken(cookies().get(SETUP_COOKIE_NAME)?.value);
    if (!setup || setup.userId !== userId) {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
    }

    if (!USERNAME_REGEX.test(rawUsername)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Username must be 3–24 characters using only letters, numbers, or underscores.',
        },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { ok: false, error: 'Password must be at least 8 characters.' },
        { status: 400 }
      );
    }

    const { supabaseAuth, supabaseAdmin } = getSupabaseServerClients();

    // Only a first-time victim may complete credential setup.
    const { data: profile, error: profErr } = await supabaseAdmin
      .from('profiles')
      .select('user_id, role, status, username, session_version')
      .eq('user_id', userId)
      .maybeSingle();

    if (profErr || !profile) {
      return NextResponse.json({ ok: false, error: 'Profile not found.' }, { status: 404 });
    }
    if (profile.role !== 'victim' || profile.username || profile.status === 'blocked') {
      return NextResponse.json({ ok: false, error: 'Unauthorized.' }, { status: 403 });
    }

    // Check username availability
    const { data: taken } = await supabaseAdmin
      .from('profiles')
      .select('user_id')
      .eq('username', rawUsername)
      .neq('user_id', userId)
      .maybeSingle();

    if (taken) {
      return NextResponse.json(
        { ok: false, error: 'That username is already taken. Please choose another.' },
        { status: 409 }
      );
    }

    // Save username on profile and password on Supabase Auth user
    const { error: updateProfErr } = await supabaseAdmin
      .from('profiles')
      .update({ username: rawUsername })
      .eq('user_id', userId);

    if (updateProfErr) {
      return NextResponse.json(
        { ok: false, error: 'Could not save username. Please try another.' },
        { status: 400 }
      );
    }

    const { error: authUpdateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password,
    });

    if (authUpdateErr) {
      console.error('[SETUP_CREDENTIALS_AUTH_ERROR]', authUpdateErr.message);
      return NextResponse.json(
        { ok: false, error: 'Could not set password. Please try again.' },
        { status: 400 }
      );
    }

    // Mint a Supabase access token so this session can submit evidence through
    // the processing service immediately, without a second sign-in.
    let accessToken: string | undefined;
    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
    const email = authUser?.user?.email;
    if (email) {
      const { data: signIn } = await supabaseAuth.auth.signInWithPassword({ email, password });
      accessToken = signIn?.session?.access_token;
    }

    const token = signSessionToken({ userId, version: profile.session_version, accessToken });
    const res = NextResponse.json({ ok: true, username: rawUsername });
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
    res.cookies.delete(SETUP_COOKIE_NAME);
    return res;
  } catch (err) {
    console.error('[SETUP_CREDENTIALS_ERROR]', err);
    return NextResponse.json(
      { ok: false, error: 'Failed to save credentials.' },
      { status: 500 }
    );
  }
}

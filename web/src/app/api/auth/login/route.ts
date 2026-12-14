import { NextResponse } from 'next/server';
import { checkSimpleRateLimit, clientIpHash } from '../../../../lib/server/authSecurity';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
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

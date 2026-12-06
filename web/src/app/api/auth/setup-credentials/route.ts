import { NextResponse } from 'next/server';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';
import {
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  signSessionToken,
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

    if (!USERNAME_REGEX.test(rawUsername)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Username must be 3–24 characters using only letters, numbers, or underscores.',
        },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { ok: false, error: 'Password must be at least 6 characters.' },
        { status: 400 }
      );
    }

    const { supabaseAdmin } = getSupabaseServerClients();

    // Ensure profile exists and is a victim
    const { data: profile, error: profErr } = await supabaseAdmin
      .from('profiles')
      .select('user_id, role, status')
      .eq('user_id', userId)
      .maybeSingle();

    if (profErr || !profile) {
      return NextResponse.json({ ok: false, error: 'Profile not found.' }, { status: 404 });
    }
    if (profile.status === 'blocked') {
      return NextResponse.json({ ok: false, error: 'Account is blocked.' }, { status: 403 });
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
      return NextResponse.json(
        { ok: false, error: authUpdateErr.message || 'Could not set password.' },
        { status: 400 }
      );
    }

    const token = signSessionToken({ userId });
    const res = NextResponse.json({ ok: true, username: rawUsername });
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
    return res;
  } catch (err) {
    console.error('[SETUP_CREDENTIALS_ERROR]', err);
    return NextResponse.json(
      { ok: false, error: 'Failed to save credentials.' },
      { status: 500 }
    );
  }
}

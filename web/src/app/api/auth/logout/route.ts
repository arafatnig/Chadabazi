import { NextResponse } from 'next/server';
import {
  getCurrentSession,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from '../../../../lib/server/session';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';

export async function POST() {
  const session = await getCurrentSession();
  if (session) {
    // Bump the stored version so this (and every older) token is rejected.
    const { supabaseAdmin } = getSupabaseServerClients();
    await supabaseAdmin
      .from('profiles')
      .update({ session_version: session.version + 1 })
      .eq('user_id', session.userId);
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, '', sessionCookieOptions(0));
  return res;
}

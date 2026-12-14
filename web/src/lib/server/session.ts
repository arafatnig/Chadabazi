import 'server-only';
import crypto from 'crypto';
import { cookies } from 'next/headers';
import { getSupabaseServerClients } from './supabaseAdmin';

export const SESSION_COOKIE_NAME = 'chadabazi_session';
export const SETUP_COOKIE_NAME = 'chadabazi_setup';
export const MFA_COOKIE_NAME = 'chadabazi_mfa';

export interface SessionPayload {
  userId: string;
  accessToken?: string;
  version: number;
  exp: number;
  purpose?: 'session';
}

export const SESSION_TTL_MS = 60 * 60 * 1000;

function getSigningKey(): string {
  const key =
    process.env.SESSION_SIGNING_KEY ||
    process.env.EMAIL_HASH_PEPPER ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Missing signing key for session cookie.');
  return key;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp' | 'purpose'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    purpose: 'session',
    exp: Date.now() + SESSION_TTL_MS, // matches Supabase access-token lifetime
  };
  const data = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', getSigningKey()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (
      !parsed.userId ||
      typeof parsed.version !== 'number' ||
      Date.now() > parsed.exp ||
      (parsed.purpose !== undefined && parsed.purpose !== 'session')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getCurrentSession(): Promise<SessionPayload | null> {
  const raw = cookies().get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(raw);
  if (!payload) return null;

  // A signed cookie alone is not enough: logout/password changes bump the
  // version in profiles, which invalidates every older token immediately.
  const { supabaseAdmin } = getSupabaseServerClients();
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('status, session_version')
    .eq('user_id', payload.userId)
    .maybeSingle();
  if (
    !profile ||
    profile.status === 'blocked' ||
    profile.session_version !== payload.version
  ) {
    return null;
  }
  return payload;
}

export function sessionCookieOptions(maxAgeSeconds = SESSION_TTL_MS / 1000) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: maxAgeSeconds,
  };
}

// Short-lived, single-purpose token issued only after a successful OTP verification
// for a first-time victim. It authorizes setting *their own* initial credentials.
interface SetupTokenPayload {
  userId: string;
  purpose: 'credentials-setup';
  exp: number;
}

export function signSetupToken(userId: string): string {
  const payload: SetupTokenPayload = {
    userId,
    purpose: 'credentials-setup',
    exp: Date.now() + 15 * 60 * 1000,
  };
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySetupToken(token: string | undefined): SetupTokenPayload | null {
  if (!token) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', getSigningKey()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SetupTokenPayload;
    if (parsed.purpose !== 'credentials-setup' || !parsed.userId || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setupCookieOptions() {
  return sessionCookieOptions(15 * 60);
}

// Short-lived token issued after a correct staff password. It may only be used
// to finish the email second factor; it is never accepted as a session.
export const MFA_TTL_MS = 10 * 60 * 1000;

interface MfaTokenPayload {
  userId: string;
  version: number;
  purpose: 'staff-mfa';
  exp: number;
}

export function signMfaToken(userId: string, version: number): string {
  const payload: MfaTokenPayload = {
    userId,
    version,
    purpose: 'staff-mfa',
    exp: Date.now() + MFA_TTL_MS,
  };
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyMfaToken(token: string | undefined): MfaTokenPayload | null {
  if (!token) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', getSigningKey()).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as MfaTokenPayload;
    if (
      parsed.purpose !== 'staff-mfa' ||
      !parsed.userId ||
      typeof parsed.version !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function mfaCookieOptions(maxAgeSeconds = MFA_TTL_MS / 1000) {
  return sessionCookieOptions(maxAgeSeconds);
}

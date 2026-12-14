import 'server-only';
import crypto from 'crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE_NAME = 'chadabazi_session';
export const SETUP_COOKIE_NAME = 'chadabazi_setup';

export interface SessionPayload {
  userId: string;
  accessToken?: string;
  exp: number;
}

function getSigningKey(): string {
  const key =
    process.env.SESSION_SIGNING_KEY ||
    process.env.EMAIL_HASH_PEPPER ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Missing signing key for session cookie.');
  return key;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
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
    if (!parsed.userId || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getCurrentSession(): SessionPayload | null {
  const cookieStore = cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(raw);
}

export function sessionCookieOptions(maxAgeSeconds = 7 * 24 * 60 * 60) {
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

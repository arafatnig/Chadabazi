// server-only — this file must NEVER be imported from a client component or page.
// It uses Node.js built-ins (crypto, dns) that are not available in the browser bundle.
import 'server-only';
import crypto from 'crypto';
import dns from 'dns';
import { getSupabaseServerClients } from './supabaseAdmin';

const DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '1secmail.com',
  '1secmail.net',
  '1secmail.org',
  'anonymbox.com',
  'binkmail.com',
  'bobmail.info',
  'burnermail.io',
  'crazymailing.com',
  'deadaddress.com',
  'despam.it',
  'dispostable.com',
  'dodgeit.com',
  'dropmail.me',
  'e4ward.com',
  'emailondeck.com',
  'fakeinbox.com',
  'filzmail.com',
  'garbagemail.org',
  'getnada.com',
  'gishpuppy.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'haltospam.com',
  'harakirimail.com',
  'inboxbear.com',
  'incognitomail.com',
  'incognitomail.org',
  'instant-mail.de',
  'jetable.org',
  'kasmail.com',
  'klassmaster.com',
  'kurzepost.de',
  'linshi-email.com',
  'mailcatch.com',
  'maildrop.cc',
  'mailexpire.com',
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'mailnesia.com',
  'mailsac.com',
  'meltmail.com',
  'messagebeamer.de',
  'mierdamail.com',
  'mintemail.com',
  'moakt.com',
  'mohmal.com',
  'mt2014.com',
  'mytemp.email',
  'nervmich.net',
  'netzidiot.de',
  'no-spam.ws',
  'nobulk.com',
  'noclickemail.com',
  'nogmailspam.info',
  'nomail.xl.cx',
  'nomorespamemails.com',
  'nospam.ze.tc',
  'nospamfor.us',
  'nowmymail.com',
  'objectmail.com',
  'obobbo.com',
  'oneoffemail.com',
  'pokemail.net',
  'pookmail.com',
  'quickinbox.com',
  'rcpt.at',
  'recode.me',
  'recursor.net',
  'rppkn.com',
  'safe-mail.net',
  'selfdestructingmail.com',
  'sendspamhere.com',
  'sharklasers.com',
  'shiftmail.com',
  'shortmail.net',
  'sibmail.com',
  'skeefmail.com',
  'slopsbox.com',
  'smellfear.com',
  'snakemail.com',
  'sneakemail.com',
  'sofort-mail.de',
  'sogetthis.com',
  'soodonims.com',
  'spam4.me',
  'spamavert.com',
  'spambob.com',
  'spambog.com',
  'spambox.us',
  'spamcero.com',
  'spamcon.org',
  'spamcorptastic.com',
  'spamcowboy.com',
  'spamday.com',
  'spamex.com',
  'spamfree24.org',
  'spamgourmet.com',
  'spamhereplease.com',
  'spamhole.com',
  'spaml.com',
  'spammotel.com',
  'spamobox.com',
  'spamspot.com',
  'spamthis.co.uk',
  'superrito.com',
  'suremail.info',
  'teewars.org',
  'teleworm.us',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempmail.com',
  'tempr.email',
  'thankyou2010.com',
  'thisisnotmyrealemail.com',
  'throwawaymail.com',
  'tmail.ws',
  'tmpmail.net',
  'tmpmail.org',
  'tradermail.info',
  'trash-mail.at',
  'trash-mail.com',
  'trash2009.com',
  'trashemail.de',
  'trashmail.com',
  'trashmail.me',
  'trashymail.com',
  'tyldd.com',
  'uggsrock.com',
  'wegwerfmail.de',
  'wh4f.org',
  'whyspam.me',
  'willselfdestruct.com',
  'xoxy.net',
  'yopmail.com',
  'yopmail.fr',
  'zehnminutenmail.de',
  'zippymail.info',
  'zoemail.org',
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmailFormat(email: string): boolean {
  const normalized = normalizeEmail(email);
  return EMAIL_REGEX.test(normalized) && normalized.length <= 254;
}

/**
 * Checks if the email domain (or any parent domain, e.g. sub.mailinator.com)
 * belongs to a known disposable / temporary email provider.
 */
export function isDisposableEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[1]) return true;
  const domain = parts[1];

  const segments = domain.split('.');
  for (let i = 0; i < segments.length - 1; i++) {
    const candidate = segments.slice(i).join('.');
    if (DISPOSABLE_DOMAINS.has(candidate)) {
      return true;
    }
  }
  return false;
}

/**
 * Verifies via DNS MX lookup that the email domain actually has mail servers
 * configured and can receive real emails (blocks fake/typo domains).
 */
const mxCache = new Map<string, { hasMx: boolean; expiresAt: number }>();

export async function verifyEmailDomainHasMx(email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  const domain = normalized.split('@')[1];
  if (!domain) return false;

  const cached = mxCache.get(domain);
  if (cached && cached.expiresAt > Date.now()) return cached.hasMx;

  let hasMx = false;
  try {
    const records = await dns.promises.resolveMx(domain);
    hasMx = Array.isArray(records) && records.length > 0 && records.some((r) => Boolean(r.exchange));
  } catch {
    hasMx = false;
  }
  if (mxCache.size > 500) {
    mxCache.forEach((value, key) => {
      if (value.expiresAt <= Date.now()) mxCache.delete(key);
    });
  }
  mxCache.set(domain, { hasMx, expiresAt: Date.now() + 60 * 60 * 1000 });
  return hasMx;
}

export function hashEmailForRegistry(email: string): string {
  const pepper = process.env.EMAIL_HASH_PEPPER;
  if (!pepper) {
    throw new Error('Missing EMAIL_HASH_PEPPER environment variable.');
  }
  const normalized = normalizeEmail(email);
  return crypto.createHmac('sha256', pepper).update(normalized).digest('hex');
}

export function generatePseudonymId(): string {
  const bytes = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `ANON-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}`;
}

// Receives mail? Addresses like admin@chadabazi.local are internal-only
// identifiers and can never receive a one-time code.
export function isPlaceholderEmail(email: string): boolean {
  const domain = normalizeEmail(email).split('@')[1] ?? '';
  return domain.endsWith('.local') || domain.endsWith('.internal');
}

export function maskEmail(email: string): string {
  const normalized = normalizeEmail(email);
  const [local, domain] = normalized.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

// ─── Shared (database-backed) rate limiting ──────────────────────────────────
// Migration 009 creates the counter table and RPC functions. Using the DB
// instead of process memory makes limits survive restarts and work across
// every serverless instance.
const MAX_OTP_FAILURES = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

type RateRow = { allowed?: boolean; locked?: boolean; retry_after_seconds?: number };

function firstRow(data: unknown): RateRow | null {
  const row = Array.isArray(data) ? data[0] : data;
  return (row as RateRow | undefined) ?? null;
}

export async function checkOtpRateLimit(emailHash: string): Promise<{
  allowed: boolean;
  retryAfterSeconds?: number;
}> {
  const { supabaseAdmin } = getSupabaseServerClients();
  const { data, error } = await supabaseAdmin.rpc('check_rate_state', {
    p_key: `otp-fail:${emailHash}`,
  });
  const row = firstRow(data);
  if (error || !row || typeof row.allowed !== 'boolean') {
    console.error('[OTP_RATE_CHECK_ERROR]', error?.message ?? 'No response from rate-limit RPC');
    return { allowed: false, retryAfterSeconds: 60 };
  }
  return {
    allowed: row.allowed,
    retryAfterSeconds: row.retry_after_seconds ?? 0,
  };
}

export async function recordOtpFailure(emailHash: string): Promise<{
  locked: boolean;
  remainingAttempts: number;
}> {
  const { supabaseAdmin } = getSupabaseServerClients();
  const { data, error } = await supabaseAdmin.rpc('record_otp_failure', {
    p_key: `otp-fail:${emailHash}`,
    p_max: MAX_OTP_FAILURES,
    p_lock_ms: LOCK_DURATION_MS,
  });
  const row = firstRow(data);
  if (error || !row || typeof row.locked !== 'boolean') {
    console.error('[OTP_FAILURE_RECORD_ERROR]', error?.message ?? 'No response from rate-limit RPC');
    return { locked: true, remainingAttempts: 0 };
  }
  return {
    locked: row.locked,
    remainingAttempts: row.locked ? 0 : Math.max(0, MAX_OTP_FAILURES - 1),
  };
}

export async function clearOtpFailures(emailHash: string): Promise<void> {
  const { supabaseAdmin } = getSupabaseServerClients();
  await supabaseAdmin.rpc('clear_rate_limit', { p_key: `otp-fail:${emailHash}` });
}

export function clientIpHash(req: Request): string {
  const raw =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

export async function checkSimpleRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { supabaseAdmin } = getSupabaseServerClients();
  const { data, error } = await supabaseAdmin.rpc('consume_rate_limit', {
    p_key: key,
    p_max: maxAttempts,
    p_window_ms: windowMs,
  });
  const row = firstRow(data);
  if (error || !row || typeof row.allowed !== 'boolean') {
    console.error('[RATE_LIMIT_RPC_ERROR]', error?.message ?? 'No response from rate-limit RPC');
    return { allowed: false, retryAfterSeconds: 60 };
  }
  return {
    allowed: row.allowed,
    retryAfterSeconds: row.retry_after_seconds ?? 0,
  };
}

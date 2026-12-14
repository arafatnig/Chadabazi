// server-only — this file must NEVER be imported from a client component or page.
// It uses Node.js built-ins (crypto, dns) that are not available in the browser bundle.
import 'server-only';
import crypto from 'crypto';
import dns from 'dns';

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
export async function verifyEmailDomainHasMx(email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  const domain = normalized.split('@')[1];
  if (!domain) return false;
  try {
    const records = await dns.promises.resolveMx(domain);
    return Array.isArray(records) && records.length > 0 && records.some((r) => Boolean(r.exchange));
  } catch {
    return false;
  }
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

// ─── OTP rate-limiting ────────────────────────────────────────────────────────
interface AttemptRecord {
  failures: number;
  lockedUntil: number | null;
}

const otpAttemptStore = new Map<string, AttemptRecord>();
const MAX_OTP_FAILURES = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export function checkOtpRateLimit(emailHash: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
} {
  const record = otpAttemptStore.get(emailHash);
  if (!record || !record.lockedUntil) {
    return { allowed: true };
  }

  const now = Date.now();
  if (now < record.lockedUntil) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((record.lockedUntil - now) / 1000),
    };
  }

  otpAttemptStore.delete(emailHash);
  return { allowed: true };
}

export function recordOtpFailure(emailHash: string): {
  locked: boolean;
  remainingAttempts: number;
} {
  const current = otpAttemptStore.get(emailHash) ?? { failures: 0, lockedUntil: null };
  const failures = current.failures + 1;

  if (failures >= MAX_OTP_FAILURES) {
    otpAttemptStore.set(emailHash, {
      failures,
      lockedUntil: Date.now() + LOCK_DURATION_MS,
    });
    return { locked: true, remainingAttempts: 0 };
  }

  otpAttemptStore.set(emailHash, { failures, lockedUntil: null });
  return { locked: false, remainingAttempts: MAX_OTP_FAILURES - failures };
}

export function clearOtpFailures(emailHash: string): void {
  otpAttemptStore.delete(emailHash);
}

// ─── Generic in-process rate limiting ─────────────────────────────────────────
// Used for login guesses and OTP sends. This is per-process only; on
// serverless/multi-instance hosting it should be replaced with a shared store.
interface SimpleRateRecord {
  count: number;
  resetAt: number;
}
const simpleRateStore = new Map<string, SimpleRateRecord>();

export function clientIpHash(req: Request): string {
  const raw =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

export function checkSimpleRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  if (simpleRateStore.size > 1000) {
    simpleRateStore.forEach((record, key) => {
      if (now >= record.resetAt) simpleRateStore.delete(key);
    });
  }

  const record = simpleRateStore.get(key);
  if (!record || now >= record.resetAt) {
    simpleRateStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (record.count >= maxAttempts) {
    return { allowed: false, retryAfterSeconds: Math.ceil((record.resetAt - now) / 1000) };
  }
  record.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

import { NextResponse } from 'next/server';
import {
  checkOtpRateLimit,
  checkSimpleRateLimit,
  clientIpHash,
  hashEmailForRegistry,
  isDisposableEmail,
  isValidEmailFormat,
  normalizeEmail,
  verifyEmailDomainHasMx,
} from '../../../../lib/server/authSecurity';
import { getSupabaseServerClients } from '../../../../lib/server/supabaseAdmin';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const rawEmail = typeof body?.email === 'string' ? body.email : '';
    const email = normalizeEmail(rawEmail);

    if (!isValidEmailFormat(email)) {
      return NextResponse.json(
        { ok: false, error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    const emailHash = hashEmailForRegistry(email);

    // Limit OTP emails (email-bombing) before doing any DNS work. The key uses
    // the peppered hash so raw addresses are never stored.
    const sendRate = await checkSimpleRateLimit(
      `otp-send:${clientIpHash(req)}:${emailHash}`,
      3,
      60 * 60 * 1000
    );
    if (!sendRate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many verification emails requested. Please try again later.' },
        { status: 429 }
      );
    }

    // 1. Block known disposable / temporary email domains & subdomains
    if (isDisposableEmail(email)) {
      return NextResponse.json(
        { ok: false, error: 'Disposable or temporary email domains are not allowed.' },
        { status: 400 }
      );
    }

    // 2. Verify domain has real MX mail servers via DNS
    const hasMx = await verifyEmailDomainHasMx(email);
    if (!hasMx) {
      return NextResponse.json(
        { ok: false, error: 'Email domain cannot receive mail. Please use a real email address.' },
        { status: 400 }
      );
    }

    // 3. Rate limit check by HMAC-hashed email
    const rate = await checkOtpRateLimit(emailHash);
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many failed attempts. Verification is locked for 15 minutes.' },
        { status: 429 }
      );
    }

    const { supabaseAuth, supabaseAdmin } = getSupabaseServerClients();

    // 4. FR-22: Check if this hashed email belongs to a permanently blocked user
    const { data: existingHash } = await supabaseAdmin
      .from('identity_hashes')
      .select('user_id, blocked')
      .eq('email_hash', emailHash)
      .maybeSingle();

    if (existingHash?.blocked) {
      // Do not reveal whether an account exists for this address.
      return NextResponse.json(
        { ok: false, error: 'Unable to send a verification code.' },
        { status: 400 }
      );
    }

    // 5. Send real OTP email via Supabase Auth
    const { error: otpError } = await supabaseAuth.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
      },
    });

    if (otpError) {
      console.error('[REQUEST_OTP_SEND_ERROR]', otpError.message);
      return NextResponse.json(
        { ok: false, error: 'Failed to send verification email. Please try again.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[REQUEST_OTP_ERROR]', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to send verification code right now.' },
      { status: 500 }
    );
  }
}

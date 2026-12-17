import type { NextRequest } from 'next/server';

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

interface TurnstileVerifyApiResponse {
  success?: boolean;
  'error-codes'?: string[];
}

export interface TurnstileVerificationResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

export function getClientIp(req: NextRequest): string | undefined {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;

  const forwardedFor = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwardedFor) return forwardedFor;

  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  return undefined;
}

export async function verifyTurnstileToken(
  token: unknown,
  remoteIp?: string
): Promise<TurnstileVerificationResult> {
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();

  // Als de secret key nog niet is ingesteld (bijv. lokaal tijdens development), blokkeren we niet
  if (!secretKey) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[turnstile] TURNSTILE_SECRET_KEY is niet ingesteld; verificatie overgeslagen.');
    }
    return { ok: true, skipped: true };
  }

  const cleanedToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanedToken) {
    return {
      ok: false,
      error: 'Beveiligingscontrole ontbreekt of is verlopen. Probeer het opnieuw.',
    };
  }

  try {
    const formData = new URLSearchParams();
    formData.set('secret', secretKey);
    formData.set('response', cleanedToken);
    if (remoteIp) {
      formData.set('remoteip', remoteIp);
    }

    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData.toString(),
    });

    if (!res.ok) {
      console.error('[turnstile] Siteverify HTTP error:', res.status);
      return {
        ok: false,
        error: 'Beveiligingscontrole kon niet worden uitgevoerd. Probeer het opnieuw.',
      };
    }

    const data = (await res.json().catch(() => ({}))) as TurnstileVerifyApiResponse;
    if (!data.success) {
      console.warn('[turnstile] Verificatie geweigerd:', data['error-codes']);
      return {
        ok: false,
        error: 'Beveiligingscontrole mislukt of verlopen. Probeer het opnieuw.',
      };
    }

    return { ok: true };
  } catch (err) {
    console.error('[turnstile] Unexpected error:', err);
    return {
      ok: false,
      error: 'Beveiligingscontrole kon niet worden uitgevoerd. Probeer het opnieuw.',
    };
  }
}

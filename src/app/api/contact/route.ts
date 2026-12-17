import { NextRequest, NextResponse } from 'next/server';
import { sendContactFormEmail } from '@/lib/email';
import { getClientIp, verifyTurnstileToken } from '@/lib/turnstile';

export const runtime = 'nodejs';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SUBJECT_LABELS: Record<string, string> = {
  tip: 'Tip voor de redactie (nieuws / hotspot)',
  evenement: 'Vraag over een evenement / agenda',
  adverteren: 'Adverteren & Partnerschappen',
  overig: 'Overige vraag of opmerking',
};

function getRequestOrigin(req: NextRequest): string {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwardedHost) {
    return `${forwardedProto || 'https'}://${forwardedHost}`;
  }
  const host = req.headers.get('host')?.trim();
  if (host) {
    const proto = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
    return `${proto}://${host}`;
  }
  return 'https://uitinarnhem.nl';
}

export async function POST(req: NextRequest) {
  try {
    let body: {
      name?: unknown;
      email?: unknown;
      subject?: unknown;
      message?: unknown;
      website?: unknown;
      turnstileToken?: unknown;
    };

    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: 'Ongeldig verzoek. Probeer het opnieuw.' },
        { status: 400 }
      );
    }

    // Eenvoudige honeypot tegen spambots
    if (typeof body.website === 'string' && body.website.trim().length > 0) {
      return NextResponse.json({ ok: true }, { status: 200 });
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const subjectKey = typeof body.subject === 'string' ? body.subject.trim() : 'overig';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!name) {
      return NextResponse.json({ error: 'Vul je naam in.' }, { status: 400 });
    }
    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json({ error: 'Vul een geldig e-mailadres in.' }, { status: 400 });
    }
    if (!message || message.length < 5) {
      return NextResponse.json(
        { error: 'Vul een bericht in (minimaal 5 tekens).' },
        { status: 400 }
      );
    }

    const turnstile = await verifyTurnstileToken(body.turnstileToken, getClientIp(req));
    if (!turnstile.ok) {
      return NextResponse.json(
        { error: turnstile.error || 'Beveiligingscontrole mislukt. Probeer het opnieuw.' },
        { status: 400 }
      );
    }

    const subjectLabel = SUBJECT_LABELS[subjectKey] || SUBJECT_LABELS.overig;
    const result = await sendContactFormEmail({
      name,
      email,
      subjectLabel,
      message,
      siteUrl: process.env.NEXT_PUBLIC_SITE_URL || getRequestOrigin(req),
    });

    if (!result.sent) {
      console.error('[api/contact] Versturen mislukt:', result.error);
      return NextResponse.json(
        {
          error:
            'Het versturen van je bericht is helaas niet gelukt. Probeer het later opnieuw of mail direct naar info@uitinarnhem.nl.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    console.error('[api/contact] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Er ging iets mis bij het versturen van je bericht. Probeer het later opnieuw.' },
      { status: 500 }
    );
  }
}

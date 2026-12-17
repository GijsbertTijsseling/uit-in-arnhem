import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getClientIp, verifyTurnstileToken } from '@/lib/turnstile';

export const runtime = 'nodejs';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface MailchimpErrorResponse {
  title?: string;
  detail?: string;
  status?: number;
}

interface MailchimpMemberResponse {
  status?: string;
}

function getMailchimpConfig() {
  const apiKey = process.env.MAILCHIMP_API_KEY?.trim();
  const audienceId = process.env.MAILCHIMP_AUDIENCE_ID?.trim();
  const serverPrefix = apiKey?.includes('-') ? apiKey.split('-').pop()?.trim() : undefined;

  if (!apiKey || !audienceId || !serverPrefix) {
    return null;
  }

  return {
    apiKey,
    audienceId,
    serverPrefix,
  };
}

function buildAuthHeader(apiKey: string): string {
  return `Basic ${Buffer.from(`anystring:${apiKey}`).toString('base64')}`;
}

export async function POST(req: NextRequest) {
  try {
    let body: { email?: unknown; website?: unknown; turnstileToken?: unknown };
    try {
      body = (await req.json()) as {
        email?: unknown;
        website?: unknown;
        turnstileToken?: unknown;
      };
    } catch {
      return NextResponse.json(
        { error: 'Ongeldig verzoek. Probeer het opnieuw.' },
        { status: 400 }
      );
    }

    // Eenvoudige honeypot tegen spambots
    if (typeof body.website === 'string' && body.website.trim().length > 0) {
      return NextResponse.json(
        {
          ok: true,
          message: 'Bedankt! Je bent ingeschreven voor de wekelijkse uittips.',
        },
        { status: 200 }
      );
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json(
        { error: 'Vul een geldig e-mailadres in.' },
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

    const config = getMailchimpConfig();
    if (!config) {
      console.error(
        '[newsletter/subscribe] Mailchimp niet geconfigureerd (MAILCHIMP_API_KEY of MAILCHIMP_AUDIENCE_ID ontbreekt).'
      );
      return NextResponse.json(
        {
          error:
            'De nieuwsbriefkoppeling is nog niet geconfigureerd. Probeer het later opnieuw.',
        },
        { status: 503 }
      );
    }

    const { apiKey, audienceId, serverPrefix } = config;
    const baseUrl = `https://${serverPrefix}.api.mailchimp.com/3.0/lists/${encodeURIComponent(
      audienceId
    )}/members`;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: buildAuthHeader(apiKey),
    };

    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email_address: email,
        status: 'subscribed',
      }),
    });

    if (createRes.ok) {
      return NextResponse.json(
        {
          ok: true,
          status: 'subscribed',
          message: 'Bedankt! Je bent ingeschreven voor de wekelijkse uittips.',
        },
        { status: 201 }
      );
    }

    const errorData = (await createRes.json().catch(() => ({}))) as MailchimpErrorResponse;

    if (createRes.status === 400 && errorData.title === 'Member Exists') {
      const subscriberHash = createHash('md5').update(email).digest('hex');
      const memberUrl = `${baseUrl}/${subscriberHash}`;

      const lookupRes = await fetch(memberUrl, {
        method: 'GET',
        headers,
      });

      if (lookupRes.ok) {
        const member = (await lookupRes.json().catch(() => ({}))) as MailchimpMemberResponse;

        if (member.status === 'subscribed') {
          return NextResponse.json(
            {
              ok: true,
              alreadySubscribed: true,
              message: 'Je staat al ingeschreven voor de wekelijkse uittips.',
            },
            { status: 200 }
          );
        }

        if (member.status === 'pending') {
          return NextResponse.json(
            {
              ok: true,
              pending: true,
              message:
                'Je inschrijving wacht nog op bevestiging. Check je inbox of spammap.',
            },
            { status: 200 }
          );
        }

        if (member.status === 'unsubscribed') {
          // Mailchimp vereist 'pending' (bevestigingsmail) om een uitgeschreven adres via API opnieuw aan te melden
          const resubRes = await fetch(memberUrl, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ status: 'pending' }),
          });

          if (resubRes.ok) {
            return NextResponse.json(
              {
                ok: true,
                pending: true,
                message:
                  'Welkom terug! Check je inbox om je inschrijving opnieuw te bevestigen.',
              },
              { status: 200 }
            );
          }
        }
      }

      return NextResponse.json(
        {
          error:
            'Dit e-mailadres kan momenteel niet opnieuw worden ingeschreven. Probeer een ander e-mailadres.',
        },
        { status: 400 }
      );
    }

    if (createRes.status === 400 && errorData.title === 'Invalid Resource') {
      return NextResponse.json(
        { error: 'Dit e-mailadres lijkt ongeldig of kan niet worden gebruikt.' },
        { status: 400 }
      );
    }

    if (
      createRes.status === 400 &&
      errorData.title === 'Forgotten Email Not Subscribed'
    ) {
      return NextResponse.json(
        {
          error:
            'Dit e-mailadres is eerder definitief verwijderd en kan niet automatisch opnieuw worden toegevoegd.',
        },
        { status: 400 }
      );
    }

    console.error('[newsletter/subscribe] Mailchimp API error:', {
      status: createRes.status,
      title: errorData.title,
      detail: errorData.detail,
    });

    return NextResponse.json(
      { error: 'Inschrijven is helaas niet gelukt. Probeer het later opnieuw.' },
      { status: 502 }
    );
  } catch (err) {
    console.error('[newsletter/subscribe] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Er ging iets mis bij het inschrijven. Probeer het later opnieuw.' },
      { status: 500 }
    );
  }
}

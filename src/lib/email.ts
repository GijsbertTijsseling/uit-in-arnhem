import { Resend } from 'resend';

export interface EventSubmissionEmailData {
  title: string;
  category: string;
  start_date: string;
  end_date?: string | null;
  venue_name: string;
  venue_address?: string;
  venue_city?: string;
  price_type: 'free' | 'paid' | 'donation';
  price_from?: number | null;
  ticket_url?: string;
  hero_image_url?: string;
  short_description: string;
  full_description?: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string;
  submission_notes?: string;
  siteUrl?: string;
}

export interface EmailSendResult {
  sent: boolean;
  skipped?: boolean;
  id?: string;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateTimeNl(isoString?: string | null): string {
  if (!isoString) return 'Niet opgegeven';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  return new Intl.DateTimeFormat('nl-NL', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Europe/Amsterdam',
  }).format(date);
}

function formatPrice(
  priceType: EventSubmissionEmailData['price_type'],
  priceFrom?: number | null
): string {
  if (priceType === 'free') return 'Gratis';
  if (priceType === 'donation') return 'Op donatiebasis';
  if (typeof priceFrom === 'number' && priceFrom > 0) {
    return `Vanaf €${priceFrom.toFixed(2).replace('.', ',')}`;
  }
  return 'Betaald';
}

function cleanEnvValue(raw?: string): string {
  if (!raw) return '';
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

function parseRecipientList(raw?: string): string[] {
  const cleaned = cleanEnvValue(raw);
  if (!cleaned) return [];
  return cleaned
    .split(',')
    .map((email) => cleanEnvValue(email))
    .filter(Boolean);
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function resolvePublicSiteUrl(siteUrl?: string): string {
  const raw = (siteUrl || process.env.NEXT_PUBLIC_SITE_URL || 'https://uitinarnhem.nl').replace(
    /\/+$/,
    ''
  );
  // Voor e-mailclients (logo-afbeelding) nooit localhost gebruiken als fallback
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(raw)) {
    return 'https://uitinarnhem.nl';
  }
  return raw;
}

interface EmailLayoutOptions {
  preheader: string;
  heading: string;
  intro: string;
  bodyHtml: string;
  siteUrl: string;
  footerNote: string;
}

function renderEmailLayout({
  preheader,
  heading,
  intro,
  bodyHtml,
  siteUrl,
  footerNote,
}: EmailLayoutOptions): string {
  const logoLightUrl = `${siteUrl}/logo.png`;
  const logoDarkUrl = `${siteUrl}/logo-dark.png`;
  const agendaUrl = `${siteUrl}/agenda`;

  return `
<!DOCTYPE html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <meta name="supported-color-schemes" content="light dark" />
    <title>${escapeHtml(heading)}</title>
    <style>
      :root {
        color-scheme: light dark;
        supported-color-schemes: light dark;
      }
      .logo-dark {
        display: none !important;
        max-height: 0 !important;
        overflow: hidden !important;
      }
      @media (prefers-color-scheme: dark) {
        body,
        .email-bg,
        .email-surface {
          background-color: #141414 !important;
          color: #F5F5F5 !important;
        }
        .email-divider {
          border-color: #2A2A2A !important;
        }
        .email-card {
          background-color: #1E1E1E !important;
          border-color: #2E2E2E !important;
        }
        .email-heading {
          color: #FFFFFF !important;
        }
        .email-body {
          color: #D4D0C8 !important;
        }
        .email-muted {
          color: #A39E96 !important;
        }
        .email-row-border {
          border-color: #2A2A2A !important;
        }
        .email-footer {
          background-color: #0B0B0B !important;
          border-top: 1px solid #262626 !important;
        }
        .logo-light {
          display: none !important;
          max-height: 0 !important;
          overflow: hidden !important;
        }
        .logo-dark {
          display: block !important;
          max-height: none !important;
          overflow: visible !important;
        }
      }
    </style>
  </head>
  <body class="email-bg" style="margin:0;padding:0;width:100%;background-color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#121212;-webkit-font-smoothing:antialiased;">
    <!-- Verborgen preheader voor inbox-preview -->
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
      ${escapeHtml(preheader)}
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="email-surface" style="width:100%;margin:0;padding:0;background-color:#FFFFFF;border-collapse:collapse;">
      <!-- Oranje accentlijn over de volle breedte -->
      <tr>
        <td style="height:4px;background-color:#FF4F00;font-size:0;line-height:0;">&nbsp;</td>
      </tr>

      <!-- Header met logo (light & dark variant) -->
      <tr>
        <td class="email-surface email-divider" style="padding:22px 24px 18px;background-color:#FFFFFF;border-bottom:1px solid #E7E4DF;">
          <a href="${escapeHtml(siteUrl)}" style="text-decoration:none;display:inline-block;">
            <img
              src="${escapeHtml(logoLightUrl)}"
              alt="Uit in Arnhem"
              width="136"
              height="48"
              class="logo-light"
              style="display:block;border:0;height:auto;max-width:136px;"
            />
            <img
              src="${escapeHtml(logoDarkUrl)}"
              alt="Uit in Arnhem"
              width="136"
              height="48"
              class="logo-dark"
              style="display:none;border:0;height:auto;max-width:136px;"
            />
          </a>
        </td>
      </tr>

      <!-- Titel & intro -->
      <tr>
        <td class="email-surface email-divider" style="padding:24px 24px 20px;background-color:#FFFFFF;border-bottom:1px solid #E7E4DF;">
          <h1 class="email-heading" style="margin:0;font-size:24px;line-height:1.25;font-weight:800;letter-spacing:-0.02em;color:#121212;">
            ${escapeHtml(heading)}
          </h1>
          <p class="email-body" style="margin:10px 0 0;font-size:15px;line-height:1.55;color:#494744;">
            ${escapeHtml(intro)}
          </p>
        </td>
      </tr>

      <!-- Hoofdinhoud -->
      <tr>
        <td class="email-surface" style="padding:24px 24px 28px;background-color:#FFFFFF;">
          ${bodyHtml}
        </td>
      </tr>

      <!-- Donkere footer in huisstijl -->
      <tr>
        <td class="email-footer" style="padding:24px;background-color:#121212;color:#D8D4CD;">
          <p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#FFFFFF;">
            Uit in Arnhem
          </p>
          <p style="margin:0 0 14px;font-size:12px;line-height:1.6;color:#A8A39B;">
            ${escapeHtml(footerNote)}
          </p>
          <p style="margin:0;font-size:12px;line-height:1.6;">
            <a href="${escapeHtml(agendaUrl)}" style="color:#FFFFFF;text-decoration:underline;">Uitagenda</a>
            <span style="color:#6B6761;padding:0 8px;">&middot;</span>
            <a href="${escapeHtml(siteUrl)}" style="color:#FFFFFF;text-decoration:underline;">uitinarnhem.nl</a>
            <span style="color:#6B6761;padding:0 8px;">&middot;</span>
            <a href="mailto:redactie@uitinarnhem.nl" style="color:#FF4F00;text-decoration:underline;">redactie@uitinarnhem.nl</a>
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();
}

export async function sendEventSubmissionNotification(
  event: EventSubmissionEmailData
): Promise<EmailSendResult> {
  const apiKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const recipients = parseRecipientList(process.env.EDITORIAL_NOTIFICATION_EMAIL);
  const from =
    cleanEnvValue(process.env.RESEND_FROM_EMAIL) || 'Uit in Arnhem <redactie@uitinarnhem.nl>';

  if (!apiKey) {
    console.warn('[email] RESEND_API_KEY is niet ingesteld; notificatiemail overgeslagen.');
    return { sent: false, skipped: true, error: 'RESEND_API_KEY missing' };
  }

  if (recipients.length === 0) {
    console.warn(
      '[email] EDITORIAL_NOTIFICATION_EMAIL is niet ingesteld; notificatiemail overgeslagen.'
    );
    return { sent: false, skipped: true, error: 'EDITORIAL_NOTIFICATION_EMAIL missing' };
  }

  const baseUrl = resolvePublicSiteUrl(event.siteUrl);
  const reviewUrl = `${baseUrl}/admin/agenda`;

  const startFormatted = formatDateTimeNl(event.start_date);
  const endFormatted = event.end_date ? formatDateTimeNl(event.end_date) : null;
  const priceLabel = formatPrice(event.price_type, event.price_from);
  const locationParts = [event.venue_name, event.venue_address, event.venue_city]
    .map((part) => part?.trim())
    .filter(Boolean);
  const locationLabel = locationParts.join(', ');

  const hasExtraDescription =
    Boolean(event.full_description?.trim()) &&
    event.full_description!.trim() !== event.short_description.trim();

  const previewImageUrl =
    event.hero_image_url && isSafeHttpUrl(event.hero_image_url) ? event.hero_image_url : null;

  const subject = `Nieuwe evenement-inzending ter review: ${event.title}`;

  const textLines = [
    'Er is een nieuw evenement aangemeld via Uit in Arnhem en staat klaar ter beoordeling.',
    '',
    `Titel: ${event.title}`,
    `Categorie: ${event.category}`,
    `Start: ${startFormatted}`,
    ...(endFormatted ? [`Einde: ${endFormatted}`] : []),
    `Locatie: ${locationLabel}`,
    `Toegang: ${priceLabel}`,
    ...(event.ticket_url ? [`Ticket-/info-URL: ${event.ticket_url}`] : []),
    '',
    'Korte omschrijving:',
    event.short_description,
    ...(hasExtraDescription ? ['', 'Volledige omschrijving:', event.full_description!] : []),
    '',
    'Contactgegevens indiener:',
    `Naam: ${event.contact_name}`,
    `E-mail: ${event.contact_email}`,
    ...(event.contact_phone ? [`Telefoon: ${event.contact_phone}`] : []),
    ...(event.submission_notes ? ['', 'Opmerking voor de redactie:', event.submission_notes] : []),
    '',
    `Beoordeel deze inzending in het CMS: ${reviewUrl}`,
  ];

  const bodyHtml = `
    ${previewImageUrl
      ? `<div style="margin:0 0 22px;">
            <img
              src="${escapeHtml(previewImageUrl)}"
              alt="${escapeHtml(event.title)}"
              width="536"
              style="display:block;width:100%;max-height:260px;object-fit:cover;border-radius:12px;border:1px solid #E7E4DF;"
            />
          </div>`
      : ''
    }

    <h2 class="email-heading" style="margin:0 0 16px;font-size:20px;line-height:1.3;font-weight:800;color:#121212;">
      ${escapeHtml(event.title)}
    </h2>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;line-height:1.55;color:#494744;">
      <tr>
        <td class="email-muted email-row-border" style="padding:8px 0;width:125px;color:#6B6761;vertical-align:top;border-bottom:1px solid #F5F3F0;">Categorie</td>
        <td class="email-heading email-row-border" style="padding:8px 0;color:#121212;font-weight:600;border-bottom:1px solid #F5F3F0;">${escapeHtml(event.category)}</td>
      </tr>
      <tr>
        <td class="email-muted email-row-border" style="padding:8px 0;color:#6B6761;vertical-align:top;border-bottom:1px solid #F5F3F0;">Start</td>
        <td class="email-body email-row-border" style="padding:8px 0;color:#121212;border-bottom:1px solid #F5F3F0;">${escapeHtml(startFormatted)}</td>
      </tr>
      ${endFormatted
      ? `<tr>
        <td class="email-muted email-row-border" style="padding:8px 0;color:#6B6761;vertical-align:top;border-bottom:1px solid #F5F3F0;">Einde</td>
        <td class="email-body email-row-border" style="padding:8px 0;color:#121212;border-bottom:1px solid #F5F3F0;">${escapeHtml(endFormatted)}</td>
      </tr>`
      : ''
    }
      <tr>
        <td class="email-muted email-row-border" style="padding:8px 0;color:#6B6761;vertical-align:top;border-bottom:1px solid #F5F3F0;">Locatie</td>
        <td class="email-body email-row-border" style="padding:8px 0;color:#121212;border-bottom:1px solid #F5F3F0;">${escapeHtml(locationLabel)}</td>
      </tr>
      <tr>
        <td class="email-muted ${event.ticket_url && isSafeHttpUrl(event.ticket_url) ? 'email-row-border' : ''}" style="padding:8px 0;color:#6B6761;vertical-align:top;${event.ticket_url && isSafeHttpUrl(event.ticket_url) ? 'border-bottom:1px solid #F5F3F0;' : ''}">Toegang</td>
        <td class="email-body ${event.ticket_url && isSafeHttpUrl(event.ticket_url) ? 'email-row-border' : ''}" style="padding:8px 0;color:#121212;${event.ticket_url && isSafeHttpUrl(event.ticket_url) ? 'border-bottom:1px solid #F5F3F0;' : ''}">${escapeHtml(priceLabel)}</td>
      </tr>
      ${event.ticket_url && isSafeHttpUrl(event.ticket_url)
      ? `<tr>
        <td class="email-muted" style="padding:8px 0;color:#6B6761;vertical-align:top;">Tickets / info</td>
        <td style="padding:8px 0;"><a href="${escapeHtml(event.ticket_url)}" style="color:#FF4F00;text-decoration:underline;word-break:break-all;">${escapeHtml(event.ticket_url)}</a></td>
      </tr>`
      : ''
    }
    </table>

    <div class="email-card" style="margin-top:22px;padding:18px 20px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;">
      <p class="email-muted" style="margin:0 0 6px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6B6761;">
        Korte omschrijving
      </p>
      <p class="email-body" style="margin:0;font-size:14px;line-height:1.6;color:#121212;white-space:pre-line;">
        ${escapeHtml(event.short_description)}
      </p>
      ${hasExtraDescription
      ? `<p class="email-muted" style="margin:16px 0 6px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6B6761;">
        Volledige omschrijving
      </p>
      <p class="email-body" style="margin:0;font-size:14px;line-height:1.6;color:#494744;white-space:pre-line;">
        ${escapeHtml(event.full_description!)}
      </p>`
      : ''
    }
    </div>

    <div class="email-card" style="margin-top:16px;padding:18px 20px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;">
      <p class="email-muted" style="margin:0 0 8px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6B6761;">
        Contactgegevens indiener
      </p>
      <p class="email-body" style="margin:0;font-size:14px;line-height:1.6;color:#121212;">
        <strong class="email-heading">${escapeHtml(event.contact_name)}</strong><br />
        <a href="mailto:${escapeHtml(event.contact_email)}" style="color:#FF4F00;text-decoration:underline;">${escapeHtml(event.contact_email)}</a>
        ${event.contact_phone ? `<br />${escapeHtml(event.contact_phone)}` : ''}
      </p>
      ${event.submission_notes
      ? `<p class="email-body" style="margin:12px 0 0;font-size:13px;line-height:1.55;color:#494744;white-space:pre-line;">
        <strong class="email-heading">Opmerking:</strong> ${escapeHtml(event.submission_notes)}
      </p>`
      : ''
    }
    </div>

    <div style="margin-top:26px;">
      <a href="${escapeHtml(reviewUrl)}" style="display:inline-block;padding:13px 24px;background-color:#FF4F00;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;">
        Beoordeel in het CMS
      </a>
    </div>
  `;

  const html = renderEmailLayout({
    preheader: `Nieuwe inzending: ${event.title} (${startFormatted})`,
    heading: 'Nieuwe evenement-inzending ter review',
    intro:
      'Er is een nieuw evenement aangemeld via het publieke formulier en wacht op redactionele goedkeuring.',
    bodyHtml,
    siteUrl: baseUrl,
    footerNote:
      'Je ontvangt deze notificatie omdat je e-mailadres is ingesteld voor redactie-meldingen van Uit in Arnhem. Beantwoord deze mail om direct contact op te nemen met de indiener.',
  });

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to: recipients,
      replyTo: event.contact_email,
      subject,
      html,
      text: textLines.join('\n'),
    });

    if (error) {
      console.error('[email] Fout bij versturen via Resend:', error);
      return { sent: false, error: error.message || 'Resend error' };
    }

    return { sent: true, id: data?.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Onbekende e-mailfout';
    console.error('[email] Onverwachte fout bij versturen via Resend:', err);
    return { sent: false, error: message };
  }
}

export async function sendEventSubmissionConfirmation(
  event: EventSubmissionEmailData
): Promise<EmailSendResult> {
  const apiKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const from =
    cleanEnvValue(process.env.RESEND_FROM_EMAIL) || 'Uit in Arnhem <redactie@uitinarnhem.nl>';
  const editorialRecipients = parseRecipientList(process.env.EDITORIAL_NOTIFICATION_EMAIL);
  const replyTo = editorialRecipients[0] || 'redactie@uitinarnhem.nl';

  if (!apiKey) {
    console.warn('[email] RESEND_API_KEY is niet ingesteld; bevestigingsmail overgeslagen.');
    return { sent: false, skipped: true, error: 'RESEND_API_KEY missing' };
  }

  const baseUrl = resolvePublicSiteUrl(event.siteUrl);
  const agendaUrl = `${baseUrl}/agenda`;

  const startFormatted = formatDateTimeNl(event.start_date);
  const endFormatted = event.end_date ? formatDateTimeNl(event.end_date) : null;
  const priceLabel = formatPrice(event.price_type, event.price_from);
  const locationParts = [event.venue_name, event.venue_address, event.venue_city]
    .map((part) => part?.trim())
    .filter(Boolean);
  const locationLabel = locationParts.join(', ');

  const subject = `Ontvangen: ${event.title} — Uit in Arnhem`;

  const textLines = [
    `Hoi ${event.contact_name},`,
    '',
    `Bedankt voor je inzending! We hebben jouw evenement "${event.title}" in goede orde ontvangen.`,
    '',
    'Overzicht van je aanmelding:',
    `Titel: ${event.title}`,
    `Categorie: ${event.category}`,
    `Start: ${startFormatted}`,
    ...(endFormatted ? [`Einde: ${endFormatted}`] : []),
    `Locatie: ${locationLabel}`,
    `Toegang: ${priceLabel}`,
    '',
    'Hoe gaat het nu verder?',
    '- Onze redactie bekijkt je inzending zo snel mogelijk.',
    '- Na goedkeuring verschijnt je evenement direct in de agenda op uitinarnhem.nl.',
    '- Wil je nog iets aanvullen of wijzigen? Beantwoord dan gerust deze e-mail.',
    '',
    `Bekijk de agenda: ${agendaUrl}`,
    '',
    'Met vriendelijke groet,',
    'Redactie Uit in Arnhem',
  ];

  const bodyHtml = `
    <div class="email-card" style="padding:18px 20px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;">
      <p class="email-heading" style="margin:0 0 12px;font-size:17px;font-weight:800;color:#121212;">
        ${escapeHtml(event.title)}
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;line-height:1.55;color:#494744;">
        <tr>
          <td class="email-muted" style="padding:5px 0;width:110px;color:#6B6761;vertical-align:top;">Categorie</td>
          <td class="email-body" style="padding:5px 0;color:#121212;">${escapeHtml(event.category)}</td>
        </tr>
        <tr>
          <td class="email-muted" style="padding:5px 0;color:#6B6761;vertical-align:top;">Start</td>
          <td class="email-body" style="padding:5px 0;color:#121212;">${escapeHtml(startFormatted)}</td>
        </tr>
        ${endFormatted
      ? `<tr>
          <td class="email-muted" style="padding:5px 0;color:#6B6761;vertical-align:top;">Einde</td>
          <td class="email-body" style="padding:5px 0;color:#121212;">${escapeHtml(endFormatted)}</td>
        </tr>`
      : ''
    }
        <tr>
          <td class="email-muted" style="padding:5px 0;color:#6B6761;vertical-align:top;">Locatie</td>
          <td class="email-body" style="padding:5px 0;color:#121212;">${escapeHtml(locationLabel)}</td>
        </tr>
        <tr>
          <td class="email-muted" style="padding:5px 0;color:#6B6761;vertical-align:top;">Toegang</td>
          <td class="email-body" style="padding:5px 0;color:#121212;">${escapeHtml(priceLabel)}</td>
        </tr>
      </table>
    </div>

    <div class="email-card email-body" style="margin-top:16px;padding:18px 20px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;font-size:14px;line-height:1.6;color:#494744;">
      <p class="email-heading" style="margin:0 0 8px;font-weight:700;color:#121212;">Hoe gaat het nu verder?</p>
      <ul style="margin:0;padding-left:18px;">
        <li style="margin-bottom:6px;">Onze redactie bekijkt je aanmelding <strong class="email-heading">zo snel mogelijk</strong>.</li>
        <li style="margin-bottom:6px;">Zodra het evenement is goedgekeurd, staat het direct live in de Arnhemse agenda.</li>
        <li>Wil je nog iets wijzigen of aanvullen? Beantwoord dan gerust deze e-mail.</li>
      </ul>
    </div>

    <div style="margin-top:26px;">
      <a href="${escapeHtml(agendaUrl)}" style="display:inline-block;padding:13px 24px;background-color:#FF4F00;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;">
        Bekijk de Uitagenda
      </a>
    </div>

    <p class="email-body" style="margin:26px 0 0;font-size:14px;line-height:1.6;color:#494744;">
      Met vriendelijke groet,<br />
      <strong class="email-heading" style="color:#121212;">Redactie Uit in Arnhem</strong>
    </p>
  `;

  const html = renderEmailLayout({
    preheader: `We hebben jouw evenement "${event.title}" in goede orde ontvangen.`,
    heading: 'Bedankt voor je inzending!',
    intro: `Hoi ${event.contact_name}, we hebben jouw aanmelding voor de Arnhemse agenda in goede orde ontvangen.`,
    bodyHtml,
    siteUrl: baseUrl,
    footerNote:
      'Je ontvangt deze bevestiging omdat je zojuist een evenement hebt aangemeld op uitinarnhem.nl.',
  });

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to: [event.contact_email],
      replyTo,
      subject,
      html,
      text: textLines.join('\n'),
    });

    if (error) {
      console.error('[email] Fout bij versturen bevestigingsmail via Resend:', error);
      return { sent: false, error: error.message || 'Resend error' };
    }

    return { sent: true, id: data?.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Onbekende e-mailfout';
    console.error('[email] Onverwachte fout bij versturen bevestigingsmail:', err);
    return { sent: false, error: message };
  }
}


export interface ContactFormEmailData {
  name: string;
  email: string;
  subjectLabel: string;
  message: string;
  siteUrl?: string;
}

const CONTACT_RECIPIENT = 'info@uitinarnhem.nl';

export async function sendContactFormEmail(
  contact: ContactFormEmailData
): Promise<EmailSendResult> {
  const apiKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const from =
    cleanEnvValue(process.env.RESEND_FROM_EMAIL) || 'Uit in Arnhem <redactie@uitinarnhem.nl>';

  if (!apiKey) {
    console.warn('[email] RESEND_API_KEY is niet ingesteld; contactbericht overgeslagen.');
    return { sent: false, skipped: true, error: 'RESEND_API_KEY missing' };
  }

  const baseUrl = resolvePublicSiteUrl(contact.siteUrl);
  const emailSubject = `Contactformulier (${contact.subjectLabel}): ${contact.name}`;

  const textLines = [
    'Nieuw bericht via het contactformulier op uitinarnhem.nl',
    '',
    `Naam: ${contact.name}`,
    `E-mail: ${contact.email}`,
    `Onderwerp: ${contact.subjectLabel}`,
    '',
    'Bericht:',
    contact.message,
  ];

  const bodyHtml = `
    <div class="email-card" style="padding:18px 20px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;line-height:1.55;color:#494744;">
        <tr>
          <td class="email-muted" style="padding:5px 0;width:110px;color:#6B6761;vertical-align:top;">Naam</td>
          <td class="email-body" style="padding:5px 0;color:#121212;font-weight:600;">${escapeHtml(contact.name)}</td>
        </tr>
        <tr>
          <td class="email-muted" style="padding:5px 0;color:#6B6761;vertical-align:top;">E-mail</td>
          <td class="email-body" style="padding:5px 0;color:#121212;">
            <a href="mailto:${escapeHtml(contact.email)}" style="color:#FF4F00;text-decoration:underline;">${escapeHtml(contact.email)}</a>
          </td>
        </tr>
        <tr>
          <td class="email-muted" style="padding:5px 0;color:#6B6761;vertical-align:top;">Onderwerp</td>
          <td class="email-body" style="padding:5px 0;color:#121212;">${escapeHtml(contact.subjectLabel)}</td>
        </tr>
      </table>
    </div>

    <div class="email-card email-body" style="margin-top:16px;padding:18px 20px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;font-size:14px;line-height:1.65;color:#494744;">
      <p class="email-heading" style="margin:0 0 8px;font-weight:700;color:#121212;">Bericht</p>
      <p style="margin:0;white-space:pre-line;">${escapeHtml(contact.message)}</p>
    </div>

    <p class="email-muted" style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#6B6761;">
      Je kunt direct op deze e-mail antwoorden om ${escapeHtml(contact.name)} terug te mailen.
    </p>
  `;

  const html = renderEmailLayout({
    preheader: `${contact.name} stuurde een bericht over: ${contact.subjectLabel}`,
    heading: 'Nieuw bericht via contactformulier',
    intro: `${contact.name} heeft een bericht verstuurd via het contactformulier op uitinarnhem.nl.`,
    bodyHtml,
    siteUrl: baseUrl,
    footerNote: 'Dit bericht is verstuurd via het contactformulier op uitinarnhem.nl.',
  });

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to: [CONTACT_RECIPIENT],
      replyTo: contact.email,
      subject: emailSubject,
      html,
      text: textLines.join('\n'),
    });

    if (error) {
      console.error('[email] Fout bij versturen contactbericht via Resend:', error);
      return { sent: false, error: error.message || 'Resend error' };
    }

    return { sent: true, id: data?.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Onbekende e-mailfout';
    console.error('[email] Onverwachte fout bij versturen contactbericht:', err);
    return { sent: false, error: message };
  }
}

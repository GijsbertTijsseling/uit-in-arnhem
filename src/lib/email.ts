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

function parseRecipientList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((email) => email.trim())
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

export async function sendEventSubmissionNotification(
  event: EventSubmissionEmailData
): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const recipients = parseRecipientList(process.env.EDITORIAL_NOTIFICATION_EMAIL);
  const from =
    process.env.RESEND_FROM_EMAIL?.trim() || 'Uit in Arnhem <redactie@uitinarnhem.nl>';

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

  const baseUrl = (
    event.siteUrl ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://uitinarnhem.nl'
  ).replace(/\/+$/, '');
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

  const html = `
<!DOCTYPE html>
<html lang="nl">
  <body style="margin:0;padding:24px;background-color:#FDFCFA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#121212;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E7E4DF;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;border-bottom:1px solid #E7E4DF;background-color:#FAF9F6;">
          <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#FF4F00;">
            Uit in Arnhem &middot; Redactie
          </p>
          <h1 style="margin:0;font-size:22px;line-height:1.3;color:#121212;">
            Nieuwe evenement-inzending ter review
          </h1>
          <p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#494744;">
            Er is een nieuw evenement aangemeld via het publieke formulier en wacht op redactionele goedkeuring.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <h2 style="margin:0 0 16px;font-size:18px;color:#121212;">
            ${escapeHtml(event.title)}
          </h2>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;line-height:1.5;color:#494744;">
            <tr>
              <td style="padding:8px 0;width:130px;color:#6B6761;vertical-align:top;">Categorie</td>
              <td style="padding:8px 0;color:#121212;font-weight:600;">${escapeHtml(event.category)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0;color:#6B6761;vertical-align:top;">Start</td>
              <td style="padding:8px 0;color:#121212;">${escapeHtml(startFormatted)}</td>
            </tr>
            ${
              endFormatted
                ? `<tr>
              <td style="padding:8px 0;color:#6B6761;vertical-align:top;">Einde</td>
              <td style="padding:8px 0;color:#121212;">${escapeHtml(endFormatted)}</td>
            </tr>`
                : ''
            }
            <tr>
              <td style="padding:8px 0;color:#6B6761;vertical-align:top;">Locatie</td>
              <td style="padding:8px 0;color:#121212;">${escapeHtml(locationLabel)}</td>
            </tr>
            <tr>
              <td style="padding:8px 0;color:#6B6761;vertical-align:top;">Toegang</td>
              <td style="padding:8px 0;color:#121212;">${escapeHtml(priceLabel)}</td>
            </tr>
            ${
              event.ticket_url && isSafeHttpUrl(event.ticket_url)
                ? `<tr>
              <td style="padding:8px 0;color:#6B6761;vertical-align:top;">Tickets / info</td>
              <td style="padding:8px 0;"><a href="${escapeHtml(event.ticket_url)}" style="color:#FF4F00;text-decoration:underline;word-break:break-all;">${escapeHtml(event.ticket_url)}</a></td>
            </tr>`
                : ''
            }
          </table>

          <div style="margin-top:20px;padding:16px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;">
            <p style="margin:0 0 6px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#6B6761;">
              Korte omschrijving
            </p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:#121212;white-space:pre-line;">
              ${escapeHtml(event.short_description)}
            </p>
            ${
              hasExtraDescription
                ? `<p style="margin:14px 0 6px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#6B6761;">
              Volledige omschrijving
            </p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:#494744;white-space:pre-line;">
              ${escapeHtml(event.full_description!)}
            </p>`
                : ''
            }
          </div>

          <div style="margin-top:20px;padding:16px;background-color:#F5F3F0;border-radius:12px;">
            <p style="margin:0 0 8px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#6B6761;">
              Contactgegevens indiener
            </p>
            <p style="margin:0;font-size:14px;line-height:1.6;color:#121212;">
              <strong>${escapeHtml(event.contact_name)}</strong><br />
              <a href="mailto:${escapeHtml(event.contact_email)}" style="color:#FF4F00;text-decoration:underline;">${escapeHtml(event.contact_email)}</a>
              ${event.contact_phone ? `<br />${escapeHtml(event.contact_phone)}` : ''}
            </p>
            ${
              event.submission_notes
                ? `<p style="margin:12px 0 0;font-size:13px;line-height:1.5;color:#494744;white-space:pre-line;">
              <strong>Opmerking:</strong> ${escapeHtml(event.submission_notes)}
            </p>`
                : ''
            }
          </div>

          <div style="margin-top:28px;">
            <a href="${escapeHtml(reviewUrl)}" style="display:inline-block;padding:12px 22px;background-color:#FF4F00;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;">
              Beoordeel in het CMS
            </a>
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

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
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from =
    process.env.RESEND_FROM_EMAIL?.trim() || 'Uit in Arnhem <redactie@uitinarnhem.nl>';
  const editorialRecipients = parseRecipientList(process.env.EDITORIAL_NOTIFICATION_EMAIL);
  const replyTo = editorialRecipients[0] || 'redactie@uitinarnhem.nl';

  if (!apiKey) {
    console.warn('[email] RESEND_API_KEY is niet ingesteld; bevestigingsmail overgeslagen.');
    return { sent: false, skipped: true, error: 'RESEND_API_KEY missing' };
  }

  const baseUrl = (
    event.siteUrl ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://uitinarnhem.nl'
  ).replace(/\/+$/, '');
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
    '- Onze redactie bekijkt je inzending binnen 1 tot 2 werkdagen.',
    '- Na goedkeuring verschijnt je evenement direct in de agenda op uitinarnhem.nl.',
    '- Wil je nog iets aanvullen of wijzigen? Beantwoord dan gerust deze e-mail.',
    '',
    `Bekijk de agenda: ${agendaUrl}`,
    '',
    'Met vriendelijke groet,',
    'Redactie Uit in Arnhem',
  ];

  const html = `
<!DOCTYPE html>
<html lang="nl">
  <body style="margin:0;padding:24px;background-color:#FDFCFA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#121212;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E7E4DF;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;border-bottom:1px solid #E7E4DF;background-color:#FAF9F6;">
          <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#FF4F00;">
            Uit in Arnhem
          </p>
          <h1 style="margin:0;font-size:22px;line-height:1.3;color:#121212;">
            Bedankt voor je inzending!
          </h1>
          <p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:#494744;">
            Hoi ${escapeHtml(event.contact_name)}, we hebben jouw evenement in goede orde ontvangen.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <div style="padding:18px 20px;background-color:#FAF9F6;border:1px solid #E7E4DF;border-radius:12px;">
            <p style="margin:0 0 10px;font-size:16px;font-weight:700;color:#121212;">
              ${escapeHtml(event.title)}
            </p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;line-height:1.5;color:#494744;">
              <tr>
                <td style="padding:4px 0;width:110px;color:#6B6761;vertical-align:top;">Categorie</td>
                <td style="padding:4px 0;color:#121212;">${escapeHtml(event.category)}</td>
              </tr>
              <tr>
                <td style="padding:4px 0;color:#6B6761;vertical-align:top;">Start</td>
                <td style="padding:4px 0;color:#121212;">${escapeHtml(startFormatted)}</td>
              </tr>
              ${
                endFormatted
                  ? `<tr>
                <td style="padding:4px 0;color:#6B6761;vertical-align:top;">Einde</td>
                <td style="padding:4px 0;color:#121212;">${escapeHtml(endFormatted)}</td>
              </tr>`
                  : ''
              }
              <tr>
                <td style="padding:4px 0;color:#6B6761;vertical-align:top;">Locatie</td>
                <td style="padding:4px 0;color:#121212;">${escapeHtml(locationLabel)}</td>
              </tr>
              <tr>
                <td style="padding:4px 0;color:#6B6761;vertical-align:top;">Toegang</td>
                <td style="padding:4px 0;color:#121212;">${escapeHtml(priceLabel)}</td>
              </tr>
            </table>
          </div>

          <div style="margin-top:22px;font-size:14px;line-height:1.6;color:#494744;">
            <p style="margin:0 0 8px;font-weight:700;color:#121212;">Hoe gaat het nu verder?</p>
            <ul style="margin:0;padding-left:18px;">
              <li style="margin-bottom:6px;">Onze redactie bekijkt je aanmelding binnen <strong>1 tot 2 werkdagen</strong>.</li>
              <li style="margin-bottom:6px;">Zodra het evenement is goedgekeurd, staat het direct live in de Arnhemse agenda.</li>
              <li>Wil je nog iets wijzigen of aanvullen? Beantwoord dan gerust deze e-mail.</li>
            </ul>
          </div>

          <div style="margin-top:26px;">
            <a href="${escapeHtml(agendaUrl)}" style="display:inline-block;padding:12px 22px;background-color:#FF4F00;color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;">
              Bekijk de agenda
            </a>
          </div>

          <p style="margin:26px 0 0;font-size:13px;line-height:1.5;color:#6B6761;">
            Met vriendelijke groet,<br />
            <strong style="color:#121212;">Redactie Uit in Arnhem</strong>
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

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


import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { EVENT_CATEGORIES } from '@/data/mockData';
import {
  sendEventSubmissionConfirmation,
  sendEventSubmissionNotification,
} from '@/lib/email';
import { normalizeOptionalHttpUrl } from '@/lib/utils';
import { getClientIp, verifyTurnstileToken } from '@/lib/turnstile';

export const runtime = 'nodejs';

const FALLBACK_SUPABASE_URL = 'https://ldvclkymaiopytbkjulp.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_v4FLLzJvOTLRr_FNyqreQg_pWyBfHvp';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SubmissionPayload {
  title: string;
  category?: string;
  start_date: string;
  end_date?: string | null;
  venue_name: string;
  venue_address?: string;
  venue_city?: string;
  location_id?: string | null;
  price_type?: 'free' | 'paid' | 'donation';
  price_from?: number | null;
  ticket_url?: string;
  hero_image_url?: string;
  short_description: string;
  full_description?: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string;
  submission_notes?: string;
  website?: string;
  turnstile_token?: string;
}

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || FALLBACK_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || FALLBACK_SUPABASE_ANON_KEY;

  return createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function resolveEventCategoryId(
  supabase: ReturnType<typeof getSupabaseClient>,
  categorySlug?: string | null
): Promise<string | null> {
  if (!categorySlug) return null;
  const cleanedSlug = categorySlug.trim().toLowerCase();
  if (!cleanedSlug) return null;

  const { data: existing } = await supabase
    .from('event_categories')
    .select('id')
    .eq('slug', cleanedSlug)
    .maybeSingle();

  if (existing?.id) return existing.id;

  const def = EVENT_CATEGORIES.find((c) => c.id === cleanedSlug);
  const { data: created } = await supabase
    .from('event_categories')
    .upsert(
      {
        slug: cleanedSlug,
        name: def?.label || cleanedSlug,
      },
      { onConflict: 'slug' }
    )
    .select('id')
    .maybeSingle();

  return created?.id || null;
}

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
    let body: Partial<SubmissionPayload>;
    try {
      body = (await req.json()) as Partial<SubmissionPayload>;
    } catch {
      return NextResponse.json(
        { error: 'Ongeldig verzoek. Verstuur geldige JSON.' },
        { status: 400 }
      );
    }

    // Eenvoudige honeypot tegen spambots
    if (typeof body.website === 'string' && body.website.trim().length > 0) {
      return NextResponse.json({ ok: true, slug: 'submitted' }, { status: 201 });
    }

    const turnstile = await verifyTurnstileToken(body.turnstile_token, getClientIp(req));
    if (!turnstile.ok) {
      return NextResponse.json(
        { error: turnstile.error || 'Beveiligingscontrole mislukt. Probeer het opnieuw.' },
        { status: 400 }
      );
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const category = typeof body.category === 'string' && body.category.trim()
      ? body.category.trim()
      : 'muziek';
    const startDate = typeof body.start_date === 'string' ? body.start_date.trim() : '';
    const endDate =
      typeof body.end_date === 'string' && body.end_date.trim() ? body.end_date.trim() : null;
    const venueName = typeof body.venue_name === 'string' ? body.venue_name.trim() : '';
    const venueAddress =
      typeof body.venue_address === 'string' && body.venue_address.trim()
        ? body.venue_address.trim()
        : 'Arnhem';
    const venueCity =
      typeof body.venue_city === 'string' && body.venue_city.trim()
        ? body.venue_city.trim()
        : 'Arnhem';
    const locationId =
      typeof body.location_id === 'string' && body.location_id.trim()
        ? body.location_id.trim()
        : null;
    const priceType: 'free' | 'paid' | 'donation' =
      body.price_type === 'paid' || body.price_type === 'donation' ? body.price_type : 'free';
    const priceFrom =
      priceType === 'paid' && typeof body.price_from === 'number' && Number.isFinite(body.price_from)
        ? body.price_from
        : 0;
    const parsedTicketUrl = normalizeOptionalHttpUrl(body.ticket_url);
    if (!parsedTicketUrl.valid) {
      return NextResponse.json(
        { error: 'Vul een geldige website- of ticket-URL in (bijv. www.jouwevenement.nl) of laat het veld leeg.' },
        { status: 400 }
      );
    }
    const ticketUrl = parsedTicketUrl.url;
    const heroImageUrl =
      typeof body.hero_image_url === 'string' && body.hero_image_url.trim()
        ? body.hero_image_url.trim()
        : '/logo.png';
    const shortDescription =
      typeof body.short_description === 'string' ? body.short_description.trim() : '';
    const fullDescription =
      typeof body.full_description === 'string' && body.full_description.trim()
        ? body.full_description.trim()
        : shortDescription;
    const contactName = typeof body.contact_name === 'string' ? body.contact_name.trim() : '';
    const contactEmail = typeof body.contact_email === 'string' ? body.contact_email.trim() : '';
    const contactPhone =
      typeof body.contact_phone === 'string' && body.contact_phone.trim()
        ? body.contact_phone.trim()
        : undefined;
    const submissionNotes =
      typeof body.submission_notes === 'string' && body.submission_notes.trim()
        ? body.submission_notes.trim()
        : undefined;

    if (!title) {
      return NextResponse.json({ error: 'Vul een titel in voor het evenement.' }, { status: 400 });
    }
    if (!startDate || Number.isNaN(new Date(startDate).getTime())) {
      return NextResponse.json(
        { error: 'Selecteer een geldige startdatum voor het evenement.' },
        { status: 400 }
      );
    }
    if (endDate && Number.isNaN(new Date(endDate).getTime())) {
      return NextResponse.json(
        { error: 'Selecteer een geldige einddatum voor het evenement.' },
        { status: 400 }
      );
    }
    if (!venueName) {
      return NextResponse.json(
        { error: 'Kies een locatie of vul een podium/locatienaam in.' },
        { status: 400 }
      );
    }
    if (!shortDescription) {
      return NextResponse.json(
        { error: 'Geef een korte omschrijving van 1 of 2 zinnen.' },
        { status: 400 }
      );
    }
    if (!contactName || !contactEmail || !EMAIL_REGEX.test(contactEmail)) {
      return NextResponse.json(
        { error: 'Vul een geldige naam en e-mailadres in.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseClient();

    const baseSlug = (title || 'evenement')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const timestamp = Date.now().toString().slice(-5);
    const slug = `${baseSlug}-${timestamp}`;

    const performances = [
      {
        type: 'submission_contact',
        contact_name: contactName,
        contact_email: contactEmail,
        contact_phone: contactPhone || '',
        submission_notes: submissionNotes || '',
        submitted_at: new Date().toISOString(),
      },
    ];

    const categoryId = await resolveEventCategoryId(supabase, category);

    const payload: Record<string, unknown> = {
      title,
      slug,
      description: fullDescription,
      short_description: shortDescription,
      featured_image: heroImageUrl,
      start_date: startDate,
      end_date: endDate,
      venue_name: venueName,
      venue_address: venueAddress,
      venue_city: venueCity,
      location_id: locationId,
      ...(categoryId ? { category_id: categoryId } : {}),
      price_type: priceType,
      price: priceFrom,
      ticket_url: ticketUrl || null,
      status: 'submitted', // ALWAYS submitted for external submissions
      source: 'external_submission',
      source_url: contactEmail,
      performances,
      is_highlight: false,
      is_manually_edited: true,
    };

    // Omit .select() so anonymous visitors can submit without needing SELECT RLS access on 'submitted' rows
    const { error } = await supabase.from('events').insert([payload]);

    if (error) {
      console.error('[agenda/aanmelden] Supabase insert error:', error);
      return NextResponse.json(
        { error: 'Kon het evenement niet opslaan. Probeer het opnieuw.' },
        { status: 500 }
      );
    }

    const categoryLabel =
      EVENT_CATEGORIES.find((c) => c.id === category.toLowerCase())?.label || category;

    const emailData = {
      title,
      category: categoryLabel,
      start_date: startDate,
      end_date: endDate,
      venue_name: venueName,
      venue_address: venueAddress,
      venue_city: venueCity,
      price_type: priceType,
      price_from: priceFrom,
      ticket_url: ticketUrl,
      hero_image_url: heroImageUrl,
      short_description: shortDescription,
      full_description: fullDescription,
      contact_name: contactName,
      contact_email: contactEmail,
      contact_phone: contactPhone,
      submission_notes: submissionNotes,
      siteUrl: process.env.NEXT_PUBLIC_SITE_URL || getRequestOrigin(req),
    };

    const [notificationResult, confirmationResult] = await Promise.all([
      sendEventSubmissionNotification(emailData),
      sendEventSubmissionConfirmation(emailData),
    ]);

    return NextResponse.json(
      {
        ok: true,
        slug,
        notified: notificationResult.sent,
        confirmed: confirmationResult.sent,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[agenda/aanmelden] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Er is een onverwachte fout opgetreden bij het versturen van je aanmelding.' },
      { status: 500 }
    );
  }
}


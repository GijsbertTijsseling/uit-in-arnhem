import * as React from 'react';
import { createClient } from './client';
import { Article, AgendaItem, UserProfile, Location, AgendaSource, AgendaSyncLog } from '@/types';
import { LOCATIONS_CATALOG, getLocationFromCatalog } from '@/data/locationsData';
import {
  ARTICLE_CATEGORIES,
  EVENT_CATEGORIES,
  normalizeArticleCategorySlug,
} from '@/data/mockData';

// Request-level deduplication in React Server Components (safe no-op in Client Components)
const requestCache: <T extends (...args: any[]) => any>(fn: T) => T =
  typeof (React as any).cache === 'function' ? (React as any).cache : (fn) => fn;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ARTICLE_LIST_SELECT =
  'id, slug, title, excerpt, featured_image, author_id, author_name, category_id, status, is_featured, layout_template, tags, published_at, created_at, updated_at, categories(name, slug), profiles(id, full_name)';
const ARTICLE_DETAIL_SELECT = '*, categories(name, slug), profiles(id, full_name)';

const EVENT_LIST_SELECT =
  'id, slug, title, short_description, start_date, end_date, venue_name, venue_address, venue_city, price_type, price, ticket_url, is_highlight, status, featured_image, organizer_name, location_id, source, source_id, source_url, production_id, performances, created_at, updated_at, event_categories(name, slug), locations(id, slug, name, address, postal_code, city, website, coordinates, featured_image)';
const EVENT_DETAIL_SELECT =
  '*, event_categories(name, slug), locations(id, slug, name, address, postal_code, city, website, coordinates, featured_image)';

// Helper to sanitize html string to plain text for excerpts
function cleanHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/::video\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .trim();
}

function resolveMediaImage(url?: string | null): string {
  return url || '/logo.png';
}

export function mapArticleItem(item: any): Article {
  const resolvedAuthorName =
    item.author_name?.trim() ||
    item.profiles?.full_name?.trim() ||
    'Redactie Uit in Arnhem';

  return {
    id: item.id || `art-${item.slug}`,
    slug: item.slug,
    title: item.title,
    excerpt:
      cleanHtml(item.excerpt) ||
      (item.content ? cleanHtml(item.content).slice(0, 160) + '...' : ''),
    content: item.content || '',
    featured_image_url: resolveMediaImage(
      item.featured_image ||
      item.featured_image_url
    ),
    gallery_image_urls: item.gallery_image_urls || [],
    author_id: item.author_id,
    author_name: resolvedAuthorName,
    category: normalizeArticleCategorySlug(
      item.categories?.slug || item.category_slug || item.category || 'nieuws-tips'
    ),
    tags: Array.isArray(item.tags) ? item.tags : [],
    status: item.status || 'published',
    is_featured: !!item.is_featured,
    layout_template: item.layout_template || 'standard',
    cta_block: item.cta_block,
    published_at: item.published_at || item.created_at || new Date().toISOString(),
    created_at: item.created_at || new Date().toISOString(),
    updated_at: item.updated_at,
  };
}

export async function getArticles(
  options: { includeContent?: boolean; limit?: number; throwOnError?: boolean } = {}
): Promise<Article[]> {
  try {
    const supabase = createClient();
    let query = supabase
      .from('articles')
      .select(options.includeContent ? ARTICLE_DETAIL_SELECT : ARTICLE_LIST_SELECT)
      .eq('status', 'published')
      .order('published_at', { ascending: false });

    if (options.limit && options.limit > 0) {
      query = query.limit(options.limit);
    }

    const { data, error } = await query;

    if (error || !data) {
      console.error('Error fetching articles:', error);
      if (options.throwOnError) {
        throw new Error(`Failed to fetch articles: ${error?.message || 'unknown error'}`);
      }
      return [];
    }

    return data.map(mapArticleItem);
  } catch (err) {
    console.error('Failed to get articles:', err);
    if (options.throwOnError) throw err;
    return [];
  }
}

export async function getRelatedArticles(
  options: { excludeSlug?: string; limit?: number } = {}
): Promise<Article[]> {
  try {
    const limit = options.limit ?? 3;
    const supabase = createClient();
    let query = supabase
      .from('articles')
      .select(ARTICLE_LIST_SELECT)
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(limit + 1);

    if (options.excludeSlug) {
      query = query.neq('slug', options.excludeSlug);
    }

    const { data, error } = await query;
    if (error || !data) {
      console.error('Error fetching related articles:', error);
      return [];
    }

    return data.map(mapArticleItem).slice(0, limit);
  } catch (err) {
    console.error('Failed to get related articles:', err);
    return [];
  }
}

export const getArticleBySlug = requestCache(async (slug: string): Promise<Article | null> => {
  try {
    const supabase = createClient();
    let primaryQuery = supabase
      .from('articles')
      .select(ARTICLE_DETAIL_SELECT);

    primaryQuery = UUID_REGEX.test(slug)
      ? primaryQuery.or(`slug.eq.${slug},id.eq.${slug}`)
      : primaryQuery.eq('slug', slug);

    const { data } = await primaryQuery.maybeSingle();

    if (data) {
      return mapArticleItem(data);
    }

    // Try case-insensitive lookup
    const { data: ciData } = await supabase
      .from('articles')
      .select(ARTICLE_DETAIL_SELECT)
      .ilike('slug', slug)
      .maybeSingle();

    if (ciData) {
      return mapArticleItem(ciData);
    }

    return null;
  } catch (err) {
    console.error('Failed to get article by slug:', err);
    return null;
  }
});

export function isCinemaEvent(event: { source?: string | null; category?: string | null }): boolean {
  const source = (event.source || '').toLowerCase();
  const category = (event.category || '').toLowerCase();
  return source === 'focus' || category === 'film';
}

function mapEventItem(item: any): AgendaItem {
  const loc = item.locations || (item.venue_name ? getLocationFromCatalog(item.venue_name) : null);
  return {
    id: item.id || `evt-${item.slug}`,
    slug: item.slug,
    title: item.title,
    short_description:
      cleanHtml(item.short_description) ||
      (item.description ? cleanHtml(item.description).slice(0, 140) + '...' : ''),
    full_description: item.description || '',
    hero_image_url: resolveMediaImage(
      item.featured_image ||
      item.hero_image ||
      item.hero_image_url ||
      loc?.featured_image
    ),
    category: item.event_categories?.slug || item.category_slug || item.category || 'cultuur',
    start_date: item.start_date,
    end_date: item.end_date,
    is_all_day: !!item.is_all_day,
    is_recurring: !!item.is_recurring,
    recurrence_rule: item.recurrence_rule,
    venue_name: item.venue_name || loc?.name || 'Arnhem',
    venue_address: item.venue_address || loc?.address || 'Arnhem',
    venue_city: item.venue_city || loc?.city || 'Arnhem',
    location_id: item.location_id || loc?.id || null,
    location_slug: loc?.slug || null,
    location: loc || null,
    coordinates: item.coordinates || loc?.coordinates,
    price_type: item.price_type || (item.price === 0 ? 'free' : 'paid'),
    price_from: item.price_from ?? item.price ?? null,
    price_to: item.price_to,
    ticket_url: item.ticket_url,
    organizer_name: item.organizer_name || undefined,
    status: item.status || 'published',
    is_highlight: !!item.is_highlight,
    source: item.source || 'manual',
    source_id: item.source_id,
    source_url: item.source_url,
    production_id: item.production_id,
    performances: item.performances || [],
    is_manually_edited: !!item.is_manually_edited,
    manual_override_fields: item.manual_override_fields || [],
    missing_count: item.missing_count || 0,
    missing_since: item.missing_since,
    last_synced_at: item.last_synced_at,
    created_at: item.created_at,
    updated_at: item.updated_at,
  };
}

export async function getEvents(
  options: {
    includePast?: boolean;
    includeCinema?: boolean;
    onlyCinema?: boolean;
    includeFullDescription?: boolean;
    limit?: number;
    throwOnError?: boolean;
  } = {}
): Promise<AgendaItem[]> {
  try {
    const supabase = createClient();
    let query = supabase
      .from('events')
      .select(options.includeFullDescription ? EVENT_DETAIL_SELECT : EVENT_LIST_SELECT)
      .eq('status', 'published')
      .order('start_date', { ascending: true });

    if (!options.includePast) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayIso = today.toISOString();
      query = query.or(`end_date.gte.${todayIso},and(end_date.is.null,start_date.gte.${todayIso})`);
    }

    if (options.onlyCinema) {
      query = query.eq('source', 'focus');
    } else if (!options.includeCinema) {
      query = query.neq('source', 'focus');
    }

    if (options.limit && options.limit > 0) {
      query = query.limit(options.limit);
    }

    const { data, error } = await query;

    if (error || !data) {
      console.error('Error fetching events:', error);
      if (options.throwOnError) {
        throw new Error(`Failed to fetch events: ${error?.message || 'unknown error'}`);
      }
      return [];
    }

    const mapped: AgendaItem[] = data.map(mapEventItem);

    if (options.onlyCinema) {
      return mapped.filter((item) => isCinemaEvent(item));
    }
    if (!options.includeCinema) {
      return mapped.filter((item) => !isCinemaEvent(item));
    }
    return mapped;
  } catch (err) {
    console.error('Failed to get events:', err);
    if (options.throwOnError) throw err;
    return [];
  }
}

export async function getRelatedEvents(
  options: {
    excludeSlug?: string;
    onlyCinema?: boolean;
    includeCinema?: boolean;
    limit?: number;
  } = {}
): Promise<AgendaItem[]> {
  const limit = options.limit ?? 3;
  // Fetch slightly more rows in case excludeSlug or cinema category filter trims 1-2 items
  const events = await getEvents({
    includePast: false,
    onlyCinema: options.onlyCinema,
    includeCinema: options.includeCinema,
    limit: limit + 4,
  });
  return events
    .filter((e) => !options.excludeSlug || e.slug !== options.excludeSlug)
    .slice(0, limit);
}

export function mapAdminEventItem(item: any): AgendaItem {
  const loc = item.locations || (item.venue_name ? getLocationFromCatalog(item.venue_name) : null);
  let contactInfo: any = {};
  if (Array.isArray(item.performances)) {
    const sub = item.performances.find((p: any) => p && p.type === 'submission_contact');
    if (sub) {
      contactInfo = sub;
    }
  }

  return {
    id: item.id || `evt-${item.slug}`,
    slug: item.slug,
    title: item.title,
    short_description: cleanHtml(item.short_description) || cleanHtml(item.description).slice(0, 140) + '...',
    full_description: item.description || '',
    hero_image_url: resolveMediaImage(
      item.featured_image ||
      item.hero_image ||
      item.hero_image_url ||
      loc?.featured_image
    ),
    category: item.event_categories?.slug || item.category_slug || item.category || 'cultuur',
    start_date: item.start_date,
    end_date: item.end_date,
    is_all_day: !!item.is_all_day,
    is_recurring: !!item.is_recurring,
    recurrence_rule: item.recurrence_rule,
    venue_name: item.venue_name || loc?.name || 'Arnhem',
    venue_address: item.venue_address || loc?.address || 'Arnhem',
    venue_city: item.venue_city || loc?.city || 'Arnhem',
    location_id: item.location_id || loc?.id || null,
    location_slug: loc?.slug || null,
    location: loc || null,
    coordinates: item.coordinates || loc?.coordinates,
    price_type: item.price_type || (item.price === 0 ? 'free' : 'paid'),
    price_from: item.price_from ?? item.price ?? null,
    price_to: item.price_to,
    ticket_url: item.ticket_url,
    organizer_name: contactInfo.contact_name || item.organizer_name || undefined,
    contact_name: contactInfo.contact_name || undefined,
    contact_email: contactInfo.contact_email || (item.source === 'external_submission' ? item.source_url : undefined),
    contact_phone: contactInfo.contact_phone || undefined,
    submission_notes: contactInfo.submission_notes || undefined,
    status: item.status || 'published',
    is_highlight: !!item.is_highlight,
    source: item.source || 'manual',
    source_id: item.source_id,
    source_url: item.source_url,
    production_id: item.production_id,
    performances: item.performances || [],
    is_manually_edited: !!item.is_manually_edited,
    manual_override_fields: item.manual_override_fields || [],
    missing_count: item.missing_count || 0,
    missing_since: item.missing_since,
    last_synced_at: item.last_synced_at,
    created_at: item.created_at,
    updated_at: item.updated_at,
  };
}

export async function getAllEventsForAdmin(options: { status?: string } = {}): Promise<AgendaItem[]> {
  try {
    const supabase = createClient();
    let query = supabase
      .from('events')
      .select('*, event_categories(name, slug), locations(id, slug, name, address, postal_code, city, website, coordinates, featured_image)')
      .order('created_at', { ascending: false });

    if (options.status) {
      query = query.eq('status', options.status);
    }

    const { data, error } = await query;
    if (error || !data) {
      console.error('Error fetching admin events:', error);
      return [];
    }

    return data.map(mapAdminEventItem);
  } catch (err) {
    console.error('Failed to get admin events:', err);
    return [];
  }
}

export const getEventBySlug = requestCache(async (slug: string): Promise<AgendaItem | null> => {
  try {
    const supabase = createClient();
    let primaryQuery = supabase
      .from('events')
      .select(EVENT_DETAIL_SELECT)
      .eq('status', 'published');

    primaryQuery = UUID_REGEX.test(slug)
      ? primaryQuery.or(`slug.eq.${slug},id.eq.${slug}`)
      : primaryQuery.eq('slug', slug);

    const { data } = await primaryQuery.maybeSingle();

    if (data) {
      return mapEventItem(data);
    }

    // Fallback: case-insensitive slug lookup
    const { data: ciData } = await supabase
      .from('events')
      .select(EVENT_DETAIL_SELECT)
      .eq('status', 'published')
      .ilike('slug', slug)
      .maybeSingle();

    if (ciData) {
      return mapEventItem(ciData);
    }

    return null;
  } catch (err) {
    console.error('Failed to get event by slug:', err);
    return null;
  }
});

export async function getLocations(): Promise<Location[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('locations')
      .select('*')
      .order('name', { ascending: true });

    if (error || !data || data.length === 0) {
      console.warn('Fallback to local locations catalog');
      return LOCATIONS_CATALOG;
    }

    // Deduplicate by name/slug to safeguard against duplicates
    const seen = new Set<string>();
    const result: Location[] = [];

    for (const item of data) {
      const key = (item.name || item.slug || '').trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      result.push({
        id: item.id,
        slug: item.slug,
        name: item.name,
        address: item.address || '',
        postal_code: item.postal_code || '',
        city: item.city || 'Arnhem',
        country: item.country || 'Nederland',
        phone: item.phone || '',
        website: item.website || '',
        email: item.email || '',
        description: item.description || '',
        featured_image: resolveMediaImage(item.featured_image),
        coordinates: item.coordinates,
        is_verified: !!item.is_verified,
        created_at: item.created_at,
        updated_at: item.updated_at,
      });
    }

    return result;
  } catch (err) {
    console.error('Failed to get locations from supabase:', err);
    return LOCATIONS_CATALOG;
  }
}

export const getLocationBySlug = requestCache(async (slug: string): Promise<Location | null> => {
  try {
    const supabase = createClient();
    let query = supabase.from('locations').select('*');
    query = UUID_REGEX.test(slug)
      ? query.or(`slug.eq.${slug},id.eq.${slug}`)
      : query.eq('slug', slug);

    const { data, error } = await query.maybeSingle();

    if (!error && data) {
      return {
        id: data.id,
        slug: data.slug,
        name: data.name,
        address: data.address || '',
        postal_code: data.postal_code || '',
        city: data.city || 'Arnhem',
        country: data.country || 'Nederland',
        phone: data.phone || '',
        website: data.website || '',
        email: data.email || '',
        description: data.description || '',
        featured_image: resolveMediaImage(data.featured_image),
        coordinates: data.coordinates,
        is_verified: !!data.is_verified,
        created_at: data.created_at,
        updated_at: data.updated_at,
      };
    }
  } catch (err) {
    console.error('Error fetching location by slug:', err);
  }

  // Fallback to catalog
  const fallback = getLocationFromCatalog(slug);
  return fallback || null;
});

export async function getEventsByLocation(
  locationIdOrSlug: string,
  options: { includePast?: boolean; limit?: number } = {}
): Promise<AgendaItem[]> {
  try {
    const supabase = createClient();
    const location = await getLocationBySlug(locationIdOrSlug);

    let query = supabase
      .from('events')
      .select(EVENT_LIST_SELECT)
      .eq('status', 'published')
      .order('start_date', { ascending: true });

    if (!options.includePast) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayIso = today.toISOString();
      query = query.or(`end_date.gte.${todayIso},and(end_date.is.null,start_date.gte.${todayIso})`);
    }

    // Filter directly in SQL instead of fetching all 800+ events
    const orFilters: string[] = [];
    if (location?.id && UUID_REGEX.test(location.id)) {
      orFilters.push(`location_id.eq.${location.id}`);
    } else if (UUID_REGEX.test(locationIdOrSlug)) {
      orFilters.push(`location_id.eq.${locationIdOrSlug}`);
    }

    const safeName = (location?.name || locationIdOrSlug).replace(/[,%()]/g, '').trim();
    if (safeName) {
      orFilters.push(`venue_name.ilike.%${safeName}%`);
    }

    if (orFilters.length > 0) {
      query = query.or(orFilters.join(','));
    }

    if (options.limit && options.limit > 0) {
      query = query.limit(options.limit);
    } else {
      query = query.limit(100);
    }

    const { data, error } = await query;
    if (error || !data) {
      console.error('Error fetching events by location:', error);
      return [];
    }

    return data.map(mapEventItem);
  } catch (err) {
    console.error('Failed to get events by location:', err);
    return [];
  }
}

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

async function convertImageFileToJpeg(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Canvas context niet beschikbaar.'));
          return;
        }
        ctx.drawImage(img, 0, 0);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Afbeelding converteren naar JPG is mislukt.'));
            }
          },
          'image/jpeg',
          0.9
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (ext === 'heic' || ext === 'heif' || file.type === 'image/heic' || file.type === 'image/heif') {
        reject(
          new Error(
            'HEIC/HEIF-bestanden (iPhone) worden niet ondersteund in deze browser. Zet de foto eerst om naar JPG, PNG of WebP.'
          )
        );
      } else {
        reject(
          new Error(
            `Dit bestandsformaat (${file.type || ext || 'onbekend'}) kan niet worden geladen. Gebruik JPG, PNG of WebP.`
          )
        );
      }
    };

    img.src = objectUrl;
  });
}

async function getImageDimensions(file: File | Blob, fileName = ''): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();

    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(objectUrl);
      resolve(dims);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const ext = fileName.split('.').pop()?.toLowerCase() || '';
      if (ext === 'heic' || ext === 'heif' || file.type === 'image/heic' || file.type === 'image/heif') {
        reject(
          new Error(
            'HEIC/HEIF-bestanden (iPhone) worden niet ondersteund in deze browser. Zet de foto eerst om naar JPG, PNG of WebP.'
          )
        );
      } else {
        reject(
          new Error(
            `Dit bestandsformaat (${file.type || ext || 'onbekend'}) kan niet worden geladen. Gebruik JPG, PNG of WebP.`
          )
        );
      }
    };

    img.src = objectUrl;
  });
}

export interface UploadImageOptions {
  minWidth?: number;
  minHeight?: number;
  /** Optional subfolder under `uploads/` (e.g. `'submissions'` for public event submissions). */
  folder?: string;
}

export async function uploadImageToSupabase(
  file: File,
  options: UploadImageOptions = {}
): Promise<string> {
  const supabase = createClient();

  let uploadBody: File | Blob = file;
  let contentType = file.type;
  let fileExt = MIME_TO_EXT[contentType];

  if (!ALLOWED_UPLOAD_MIME_TYPES.has(contentType)) {
    // Try browser-side conversion (handles AVIF, BMP, TIFF, and HEIC in Safari)
    if (typeof window !== 'undefined') {
      uploadBody = await convertImageFileToJpeg(file);
      contentType = 'image/jpeg';
      fileExt = 'jpg';
    } else {
      throw new Error('Alleen JPG, PNG, WebP of GIF afbeeldingen worden ondersteund.');
    }
  }

  // Validate minimum dimensions client-side before uploading
  if (typeof window !== 'undefined' && (options.minWidth || options.minHeight)) {
    const { width, height } = await getImageDimensions(uploadBody, file.name);
    if (options.minWidth && width < options.minWidth) {
      throw new Error(
        `Deze foto is te klein (${width} × ${height} px). Gebruik een afbeelding van minimaal ${options.minWidth}px breed voor een scherpe weergave.`
      );
    }
    if (options.minHeight && height < options.minHeight) {
      throw new Error(
        `Deze foto is te laag (${width} × ${height} px). Gebruik een afbeelding van minimaal ${options.minHeight}px hoog.`
      );
    }
  }

  const safeExt = fileExt || 'jpg';
  const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${safeExt}`;
  const cleanFolder = options.folder ? options.folder.replace(/^\/+|\/+$/g, '') : '';
  const filePath = cleanFolder ? `uploads/${cleanFolder}/${fileName}` : `uploads/${fileName}`;

  const { error: uploadError } = await supabase.storage
    .from('media')
    .upload(filePath, uploadBody, {
      cacheControl: '2678400',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    throw new Error(`Upload naar Supabase mislukt: ${uploadError.message}`);
  }

  const { data } = supabase.storage.from('media').getPublicUrl(filePath);
  return data.publicUrl;
}

const ALLOWED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
  'video/x-m4v',
]);

const VIDEO_MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/ogg': 'ogv',
  'video/x-m4v': 'm4v',
};

const VIDEO_EXT_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  ogg: 'video/ogg',
  m4v: 'video/x-m4v',
};

export const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB (Supabase media bucket limit)

export interface UploadVideoOptions {
  folder?: string;
}

export async function uploadVideoToSupabase(
  file: File,
  options: UploadVideoOptions = {}
): Promise<string> {
  const supabase = createClient();

  const rawExt = file.name.split('.').pop()?.toLowerCase() || '';
  const contentType =
    (file.type && ALLOWED_VIDEO_MIME_TYPES.has(file.type) ? file.type : VIDEO_EXT_TO_MIME[rawExt]) || '';

  if (!contentType || !ALLOWED_VIDEO_MIME_TYPES.has(contentType)) {
    throw new Error('Alleen MP4, WebM, MOV of M4V videobestanden worden ondersteund.');
  }

  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1).replace('.', ',');
    throw new Error(
      `Dit filmpje is te groot (${sizeMb} MB). De maximale bestandsgrootte is 50 MB; gebruik voor grotere video's een YouTube-link.`
    );
  }

  const safeExt = VIDEO_MIME_TO_EXT[contentType] || 'mp4';
  const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${safeExt}`;
  const cleanFolder = (options.folder ?? 'videos').replace(/^\/+|\/+$/g, '');
  const filePath = cleanFolder ? `uploads/${cleanFolder}/${fileName}` : `uploads/${fileName}`;

  const { error: uploadError } = await supabase.storage
    .from('media')
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    if (/mime/i.test(uploadError.message || '')) {
      throw new Error(
        'Video-uploads zijn nog niet ingeschakeld op de Supabase media-bucket. Voer eerst de storage-migratie uit.'
      );
    }
    throw new Error(`Upload naar Supabase mislukt: ${uploadError.message}`);
  }

  const { data } = supabase.storage.from('media').getPublicUrl(filePath);
  return data.publicUrl;
}

async function resolveArticleCategoryId(
  supabase: ReturnType<typeof createClient>,
  categorySlug?: string | null
): Promise<string | null> {
  const normalizedSlug = normalizeArticleCategorySlug(categorySlug);
  const { data: existing } = await supabase
    .from('categories')
    .select('id')
    .eq('slug', normalizedSlug)
    .maybeSingle();

  if (existing?.id) return existing.id;

  const def = ARTICLE_CATEGORIES.find((c) => c.id === normalizedSlug);
  const { data: created } = await supabase
    .from('categories')
    .upsert(
      {
        slug: normalizedSlug,
        name: def?.label || normalizedSlug,
        description: def?.description || null,
      },
      { onConflict: 'slug' }
    )
    .select('id')
    .maybeSingle();

  return created?.id || null;
}

async function resolveEventCategoryId(
  supabase: ReturnType<typeof createClient>,
  categorySlug?: string | null
): Promise<string | null> {
  if (!categorySlug) return null;
  const cleanedSlug = categorySlug.trim().toLowerCase();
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

export async function saveArticleToSupabase(article: Partial<Article>): Promise<{ data: any; error: any }> {
  const supabase = createClient();
  const categoryId = await resolveArticleCategoryId(supabase, article.category);
  const cleanedTags = Array.isArray(article.tags)
    ? Array.from(
        new Set(
          article.tags
            .map((t) => t.trim().toLowerCase().replace(/^#+/, ''))
            .filter(Boolean)
        )
      )
    : undefined;

  const payload: Record<string, any> = {
    title: article.title,
    slug: article.slug,
    excerpt: article.excerpt,
    content: article.content,
    featured_image: article.featured_image_url,
    status: article.status || 'published',
    layout_template: article.layout_template || 'standard',
    cta_block: article.cta_block,
    is_featured: article.is_featured ?? false,
    published_at: article.published_at || new Date().toISOString(),
    author_name: article.author_name?.trim() || null,
  };

  if (categoryId) {
    payload.category_id = categoryId;
  }

  if (cleanedTags !== undefined) {
    payload.tags = cleanedTags;
  }

  if (article.author_id) {
    payload.author_id = article.author_id;
  }

  const isUpdate = Boolean(article.id && !article.id.startsWith('art-') && isNaN(Number(article.id)));

  // Zorg dat er altijd maximaal 1 artikel tegelijk als uitgelicht gemarkeerd staat
  if (payload.is_featured) {
    let clearQuery = supabase
      .from('articles')
      .update({ is_featured: false })
      .eq('is_featured', true);
    if (isUpdate && article.id) {
      clearQuery = clearQuery.neq('id', article.id);
    }
    await clearQuery;
  }

  const execute = async (body: Record<string, any>) => {
    if (isUpdate) {
      return supabase.from('articles').update(body).eq('id', article.id).select();
    }
    return supabase.from('articles').insert([body]).select();
  };

  const result = await execute(payload);

  // Graceful fallback if the author_name column migration hasn't been applied in Supabase yet
  if (result.error && /author_name/i.test(result.error.message || '')) {
    const { author_name: _ignored, ...fallbackPayload } = payload;
    const retryResult = await execute(fallbackPayload);
    return { data: retryResult.data, error: retryResult.error };
  }

  return { data: result.data, error: result.error };
}

export async function setFeaturedArticle(
  articleId: string,
  featured = true
): Promise<{ success: boolean; error?: any }> {
  try {
    const supabase = createClient();

    if (featured) {
      const { error: clearError } = await supabase
        .from('articles')
        .update({ is_featured: false })
        .eq('is_featured', true)
        .neq('id', articleId);

      if (clearError) {
        console.error('Failed to clear previous featured article:', clearError);
        return { success: false, error: clearError };
      }
    }

    const { error } = await supabase
      .from('articles')
      .update({ is_featured: featured })
      .eq('id', articleId);

    if (error) {
      console.error('Failed to update featured article:', error);
      return { success: false, error };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || err };
  }
}

export async function deleteArticleFromSupabase(
  articleId: string
): Promise<{ success: boolean; error?: any }> {
  try {
    if (!articleId || articleId.startsWith('art-')) {
      return { success: false, error: { message: 'Ongeldig artikel-ID.' } };
    }
    const supabase = createClient();
    const { data, error } = await supabase
      .from('articles')
      .delete()
      .eq('id', articleId)
      .select('id');

    if (error) {
      console.error('Failed to delete article:', error);
      return { success: false, error };
    }

    if (!data || data.length === 0) {
      return {
        success: false,
        error: { message: 'Artikel niet gevonden of onvoldoende rechten om te verwijderen.' },
      };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: { message: err?.message || 'Kon artikel niet verwijderen.' } };
  }
}

export async function saveEventToSupabase(event: Partial<AgendaItem>): Promise<{ data: any; error: any }> {
  const supabase = createClient();
  const categoryId = await resolveEventCategoryId(supabase, event.category);
  const payload: any = {
    title: event.title,
    slug: event.slug,
    description: event.full_description,
    short_description: event.short_description,
    featured_image: event.hero_image_url,
    start_date: event.start_date,
    end_date: event.end_date,
    venue_name: event.venue_name,
    venue_address: event.venue_address,
    venue_city: event.venue_city || 'Arnhem',
    location_id: event.location_id || null,
    price_type: event.price_type || 'free',
    price: event.price_from || 0,
    ticket_url: event.ticket_url,
    status: event.status || 'published',
    is_highlight: event.is_highlight ?? false,
    // Mark as manually edited so automated scraping preserves editorial customizations
    is_manually_edited: true,
    manual_override_fields: ['title', 'description', 'short_description', 'featured_image'],
  };

  if (categoryId) {
    payload.category_id = categoryId;
  }

  if (event.id && !event.id.startsWith('evt-') && isNaN(Number(event.id))) {
    const { data, error } = await supabase
      .from('events')
      .update(payload)
      .eq('id', event.id)
      .select();
    return { data, error };
  } else {
    payload.source = 'manual';
    const { data, error } = await supabase
      .from('events')
      .insert([payload])
      .select();
    return { data, error };
  }
}

export async function submitPublicEvent(event: {
  title: string;
  category: string;
  start_date: string;
  end_date?: string | null;
  venue_name: string;
  venue_address?: string;
  venue_city?: string;
  location_id?: string | null;
  price_type: 'free' | 'paid' | 'donation';
  price_from?: number | null;
  ticket_url?: string;
  hero_image_url?: string;
  short_description: string;
  full_description: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string;
  submission_notes?: string;
  website?: string;
  turnstile_token?: string;
}): Promise<{ data: any; error: any }> {
  try {
    const response = await fetch('/api/agenda/aanmelden', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    });

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      return {
        data: null,
        error: new Error(result?.error || 'Kon het evenement niet versturen.'),
      };
    }

    return { data: result, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err : new Error('Netwerkfout bij versturen van aanmelding.'),
    };
  }
}

export async function updateEventStatus(
  eventId: string,
  newStatus: 'published' | 'rejected' | 'draft' | 'submitted'
): Promise<{ success: boolean; error?: any }> {
  try {
    const supabase = createClient();
    const { error } = await supabase
      .from('events')
      .update({
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', eventId);

    if (error) {
      console.error('Failed to update event status in supabase:', error);
      return { success: false, error };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || err };
  }
}

export async function deleteEventFromSupabase(
  eventId: string
): Promise<{ success: boolean; error?: any }> {
  try {
    if (!eventId || eventId.startsWith('evt-')) {
      return { success: false, error: { message: 'Ongeldig evenement-ID.' } };
    }
    const supabase = createClient();
    const { data, error } = await supabase
      .from('events')
      .delete()
      .eq('id', eventId)
      .select('id');

    if (error) {
      console.error('Failed to delete event:', error);
      return { success: false, error };
    }

    if (!data || data.length === 0) {
      return {
        success: false,
        error: { message: 'Evenement niet gevonden of onvoldoende rechten om te verwijderen.' },
      };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: { message: err?.message || 'Kon evenement niet verwijderen.' } };
  }
}

// Agenda Sources Management APIs
export async function getAgendaSources(): Promise<AgendaSource[]> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from('agenda_sources')
      .select('*')
      .order('name', { ascending: true });

    if (error || !data) {
      console.warn('Failed to load agenda sources from database:', error?.message);
      return [];
    }

    return data;
  } catch (err) {
    console.error('getAgendaSources failed:', err);
    return [];
  }
}

export async function saveAgendaSource(source: Partial<AgendaSource>): Promise<{ data: any; error: any }> {
  const supabase = createClient();
  const payload: any = {
    name: source.name,
    slug: source.slug,
    url: source.url,
    adapter_type: source.adapter_type || 'generic_jsonld',
    default_venue_name: source.default_venue_name,
    default_venue_address: source.default_venue_address,
    default_venue_city: source.default_venue_city || 'Arnhem',
    default_category_slug: source.default_category_slug || 'cultuur',
    sync_frequency: source.sync_frequency || 'bi-weekly',
    is_active: source.is_active ?? true,
  };

  if (source.id && !source.id.endsWith('-source')) {
    const { data, error } = await supabase
      .from('agenda_sources')
      .update(payload)
      .eq('id', source.id)
      .select();
    return { data, error };
  } else {
    const { data, error } = await supabase
      .from('agenda_sources')
      .insert([payload])
      .select();
    return { data, error };
  }
}

export async function toggleAgendaSource(id: string, is_active: boolean): Promise<{ data: any; error: any }> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('agenda_sources')
    .update({ is_active })
    .eq('id', id)
    .select();
  return { data, error };
}

export async function getAgendaSyncLogs(sourceSlug?: string): Promise<AgendaSyncLog[]> {
  try {
    const supabase = createClient();
    let query = supabase
      .from('agenda_sync_logs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(50);

    if (sourceSlug) {
      query = query.eq('source_slug', sourceSlug);
    }

    const { data, error } = await query;
    if (error || !data) {
      return [];
    }
    return data;
  } catch (err) {
    console.error('getAgendaSyncLogs error:', err);
    return [];
  }
}

export async function saveLocationToSupabase(location: Partial<Location>): Promise<{ data: any; error: any }> {
  const supabase = createClient();
  const payload: any = {
    name: location.name,
    slug: location.slug,
    address: location.address,
    postal_code: location.postal_code,
    city: location.city || 'Arnhem',
    country: location.country || 'Nederland',
    phone: location.phone,
    website: location.website,
    email: location.email,
    description: location.description,
    featured_image: location.featured_image,
    coordinates: location.coordinates,
    is_verified: location.is_verified ?? true,
  };

  if (location.id && !location.id.startsWith('loc-') && isNaN(Number(location.id))) {
    const { data, error } = await supabase
      .from('locations')
      .update(payload)
      .eq('id', location.id)
      .select();
    return { data, error };
  } else {
    const { data, error } = await supabase
      .from('locations')
      .insert([payload])
      .select();
    return { data, error };
  }
}

-- Migration: 20261203000001_add_focus_filmtheater_source.sql
-- Voeg Focus Filmtheater Arnhem toe als geautomatiseerde filmagenda bron

INSERT INTO public.agenda_sources (
  name,
  slug,
  url,
  adapter_type,
  default_venue_name,
  default_venue_address,
  default_venue_city,
  default_category_slug,
  sync_frequency,
  is_active
)
VALUES (
  'Focus Filmtheater Arnhem',
  'focus',
  'https://www.focusarnhem.nl/films',
  'focus',
  'Focus Filmtheater',
  'Audrey Hepburnplein 1',
  'Arnhem',
  'film',
  'daily',
  true
)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  url = EXCLUDED.url,
  adapter_type = EXCLUDED.adapter_type,
  default_venue_name = EXCLUDED.default_venue_name,
  default_venue_address = EXCLUDED.default_venue_address,
  default_venue_city = EXCLUDED.default_venue_city,
  default_category_slug = EXCLUDED.default_category_slug,
  sync_frequency = EXCLUDED.sync_frequency,
  is_active = true;


-- Migration: 20261204000001_allow_video_uploads_in_media_bucket.sql
-- Sta video-uploads (MP4, WebM, MOV, OGG, M4V) toe in de publieke 'media' storage bucket

UPDATE storage.buckets
SET
  allowed_mime_types = ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'application/pdf',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/ogg',
    'video/x-m4v'
  ]
WHERE id = 'media';


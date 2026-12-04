export interface ParsedYouTubeVideo {
  videoId: string;
  isShort: boolean;
  startSeconds?: number;
  embedUrl: string;
  canonicalUrl: string;
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{6,20}$/;

function parseStartTimeParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    const secs = parseInt(trimmed, 10);
    return secs > 0 ? secs : undefined;
  }
  const hmsMatch = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const hours = hmsMatch[1] ? parseInt(hmsMatch[1], 10) : 0;
    const mins = hmsMatch[2] ? parseInt(hmsMatch[2], 10) : 0;
    const secs = hmsMatch[3] ? parseInt(hmsMatch[3], 10) : 0;
    const total = hours * 3600 + mins * 60 + secs;
    return total > 0 ? total : undefined;
  }
  return undefined;
}

/**
 * Parse a YouTube URL (watch, youtu.be, embed, shorts, live) into a safe embed URL.
 * Returns null if the input is not a valid YouTube video URL.
 */
export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeVideo | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  let videoId: string | null = null;
  let isShort = false;

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    if (seg) videoId = seg;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments[0] === 'watch') {
      videoId = parsed.searchParams.get('v');
    } else if (segments[0] === 'embed' && segments[1]) {
      videoId = segments[1];
    } else if (segments[0] === 'shorts' && segments[1]) {
      videoId = segments[1];
      isShort = true;
    } else if (segments[0] === 'live' && segments[1]) {
      videoId = segments[1];
    }
  } else {
    return null;
  }

  if (!videoId || !YOUTUBE_ID_REGEX.test(videoId)) {
    return null;
  }

  const startSeconds =
    parseStartTimeParam(parsed.searchParams.get('t')) ??
    parseStartTimeParam(parsed.searchParams.get('start'));

  const embedBase = `https://www.youtube-nocookie.com/embed/${videoId}`;
  const embedUrl = startSeconds ? `${embedBase}?start=${startSeconds}` : embedBase;
  const canonicalUrl = isShort
    ? `https://www.youtube.com/shorts/${videoId}`
    : startSeconds
      ? `https://www.youtube.com/watch?v=${videoId}&t=${startSeconds}s`
      : `https://www.youtube.com/watch?v=${videoId}`;

  return {
    videoId,
    isShort,
    startSeconds,
    embedUrl,
    canonicalUrl,
  };
}

export function isSafeVideoUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^(?:https?:\/\/|\/|blob:)/i.test(trimmed);
}


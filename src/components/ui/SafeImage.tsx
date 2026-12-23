'use client';

import React, { useState } from 'react';
import Image, { type ImageProps } from 'next/image';

type FallbackStage = 'optimized' | 'unoptimized' | 'fallback';

export interface SafeImageProps extends ImageProps {
  /** Fallback image shown if both optimized and direct source fail to load */
  fallbackSrc?: string;
}

/**
 * Drop-in wrapper around `next/image`:
 * 1. Loads normally via Vercel Image Optimization (`/_next/image`) when healthy.
 * 2. If `/_next/image` errors (e.g. HTTP 402 quota limit or HTTP 400 unlisted domain),
 *    automatically retries directly from the source URL (`unoptimized`).
 * 3. If the source URL itself is broken (404/offline), falls back to `/logo.png`.
 */
export function SafeImage({
  src,
  unoptimized,
  fallbackSrc = '/logo.png',
  onError,
  alt,
  ...rest
}: SafeImageProps) {
  const srcKey = typeof src === 'string' ? src : '';
  const [errorState, setErrorState] = useState<{
    srcKey: string;
    stage: FallbackStage;
  }>({ srcKey: '', stage: 'optimized' });

  const isLocalFallback = srcKey === fallbackSrc;
  const activeStage: FallbackStage =
    errorState.srcKey === srcKey
      ? errorState.stage
      : unoptimized || isLocalFallback
        ? 'unoptimized'
        : 'optimized';

  const effectiveSrc = activeStage === 'fallback' ? fallbackSrc : src;
  const effectiveUnoptimized =
    activeStage === 'unoptimized' || activeStage === 'fallback' || Boolean(unoptimized);

  return (
    <Image
      {...rest}
      src={effectiveSrc}
      alt={alt}
      unoptimized={effectiveUnoptimized}
      onError={(e) => {
        if (activeStage === 'optimized' && !isLocalFallback) {
          setErrorState({ srcKey, stage: 'unoptimized' });
        } else if (activeStage === 'unoptimized' && fallbackSrc && !isLocalFallback) {
          setErrorState({ srcKey, stage: 'fallback' });
        }
        onError?.(e);
      }}
    />
  );
}

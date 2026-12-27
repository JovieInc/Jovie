'use client';

import { useState } from 'react';

const FULL_SPOTIFY_COVER =
  /^https:\/\/i\.scdn\.co\/image\/ab67616d0000b273([\da-f]{24})$/;
const SMALL_COVER_PX = 300;

/** Spotify's 300px copy of a 640px cover, when it still fills the slot at 2x. */
export function smallCoverUrl(src: string, slotPx: number): string {
  if (slotPx * 2 > SMALL_COVER_PX) return src;
  return src.replace(
    FULL_SPOTIFY_COVER,
    'https://i.scdn.co/image/ab67616d00001e02$1'
  );
}

/** `retryOriginal` returns false once the original itself has failed. */
export function useSmallCover(src: string, slotPx: number) {
  const [failed, setFailed] = useState<string>();
  const small = smallCoverUrl(src, slotPx);
  const url = small === failed ? src : small;
  return {
    url,
    retryOriginal: () => {
      if (url === src) return false;
      setFailed(url);
      return true;
    },
  };
}

import 'server-only';
import { z } from 'zod';
import { PLATFORM_CDN_DOMAINS } from '@/constants/platforms/cdn-domains';
import { fetchWithTimeout } from '@/lib/queries/fetch';

const metadata = z.object({
  title: z.string().trim().min(1).max(512),
  thumbnail_url: z.string().max(2048).optional(),
});

export async function playlistArtwork(playlistId: string) {
  try {
    const url = new URL('https://open.spotify.com/oembed');
    url.searchParams.set(
      'url',
      `https://open.spotify.com/playlist/${playlistId}`
    );
    const { title, thumbnail_url: thumbnail } = await fetchWithTimeout(
      url.href,
      {
        timeout: 2400,
        maxBytes: 32768,
        cache: 'no-store',
        redirect: 'error',
        schema: metadata,
      }
    );
    if (!thumbnail) return { title };
    const image = new URL(thumbnail);
    const safe =
      image.protocol === 'https:' &&
      !image.username &&
      !image.password &&
      !image.port &&
      PLATFORM_CDN_DOMAINS.spotify?.some(domain =>
        domain.startsWith('*.')
          ? image.hostname.endsWith(domain.slice(1))
          : image.hostname === domain
      );
    return { title, cover: safe ? image.href : undefined };
  } catch {
    return null;
  }
}

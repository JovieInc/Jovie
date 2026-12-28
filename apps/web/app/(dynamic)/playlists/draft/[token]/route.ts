import { randomBytes } from 'node:crypto';
import { PLATFORM_CDN_DOMAINS } from '@/constants/platforms/cdn-domains';
import { renderDraft } from '@/lib/playlist-drafts/document';
import { resolveDraft } from '@/lib/playlist-drafts/drafts.server';
import { playlistArtwork } from '@/lib/playlist-drafts/spotify.server';
import { isMetaCrawlerUserAgent } from '@/lib/utils/bot-detection';

export const fetchCache = 'force-no-store';

const privacy = {
  'Cache-Control': 'private, no-store',
  'CDN-Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const ua = request.headers.get('user-agent') ?? '';
  const preview =
    isMetaCrawlerUserAgent(ua) ||
    /bot\b|crawler|spider|unfurl|linkpreview|imessage|messagesextension/i.test(
      ua
    );
  const draft = preview ? null : await resolveDraft((await params).token);
  if (!draft)
    return new Response('Not found', { status: 404, headers: privacy });

  const artwork = await playlistArtwork(draft.playlistId);
  const nonce = randomBytes(20).toString('base64');
  const images = PLATFORM_CDN_DOMAINS.spotify
    ?.map(host => `https://${host}`)
    .join(' ');
  const headers = {
    ...privacy,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src ${images}; frame-src https://open.spotify.com`,
  };
  return new Response(renderDraft({ ...draft, ...artwork, nonce }), {
    headers,
  });
}

import { parseJsonEventStream, uiMessageChunkSchema } from 'ai';
import { readOnboardingCatalogPreview } from '@/lib/onboarding/catalog-preview';

/** Read only public fixture evidence from the chat stream. */
export async function readClaimPreviewEvidence(
  responseBody: string,
  spotifyId: string
): Promise<string> {
  const body = new Response(responseBody).body;
  if (!body) return 'lookup=no_confirmation catalog_releases=unknown';

  const stream = parseJsonEventStream({
    stream: body,
    schema: uiMessageChunkSchema,
  });
  for await (const result of stream) {
    if (!result.success || result.value.type !== 'tool-output-available') {
      continue;
    }
    const { output } = result.value;
    if (
      !output ||
      typeof output !== 'object' ||
      !('action' in output) ||
      output.action !== 'spotify_artist_confirmed'
    ) {
      continue;
    }

    const artist = 'artist' in output ? output.artist : null;
    const lookup = !artist
      ? 'artist_unavailable'
      : typeof artist === 'object' && 'id' in artist && artist.id === spotifyId
        ? 'matched'
        : 'artist_mismatch';
    const catalog = readOnboardingCatalogPreview(
      'catalog' in output ? output.catalog : null
    );
    return `lookup=${lookup} catalog_releases=${catalog?.releases.length ?? 'unknown'}`;
  }
  return 'lookup=no_confirmation catalog_releases=unknown';
}

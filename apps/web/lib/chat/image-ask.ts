import {
  type AlbumArtCapability,
  detectAlbumArtGenerationIntent,
} from '@/lib/chat/album-art-capability';
import {
  detectRetouchIntent,
  type RetouchCapability,
} from '@/lib/chat/retouch-capability';
import {
  ALBUM_ART_GENERATION_OPEN,
  ARTIST_IMAGE_GENERATION_OPEN,
} from '@/lib/constants/ai-models';

interface ImageAsk {
  readonly text: string;
  readonly toolIntent?: string | null;
}

/**
 * Whether a fixed sentence answers a cover art ask: an outage, or a plan
 * without it. While covers are off for everyone the model writes a brief.
 */
export function coverArtNeedsFixedReply(
  capability: AlbumArtCapability,
  ask: ImageAsk,
  open = ALBUM_ART_GENERATION_OPEN
): boolean {
  return (
    open &&
    capability.availability !== 'available' &&
    detectAlbumArtGenerationIntent(ask)
  );
}

/** The same for a photo edit. */
export function retouchNeedsFixedReply(
  capability: RetouchCapability,
  ask: ImageAsk,
  open = ARTIST_IMAGE_GENERATION_OPEN
): boolean {
  return (
    open && capability.availability !== 'available' && detectRetouchIntent(ask)
  );
}

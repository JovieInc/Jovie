import { providerKeysForLink } from './parse-input';
import type { LinkIdentity, ResolvedRelease, StoredLink } from './types';

/** A UPC names a whole album, so only album links answer to it. */
function isAlbumKey(providerKey: string | null): boolean {
  return providerKey?.startsWith('album:') ?? false;
}

export function identityOf(link: StoredLink | ResolvedRelease): LinkIdentity {
  return {
    isrc: link.isrc,
    upc: isAlbumKey(link.providerKey) ? link.upc : null,
    providerKeys: providerKeysForLink(link),
  };
}

/**
 * Creation refuses a link with no destination, so a stored link without one
 * was taken down (`takeDownSmartLink`).
 */
export function isTakenDown(link: Pick<StoredLink, 'providers'>): boolean {
  return link.providers.length === 0;
}

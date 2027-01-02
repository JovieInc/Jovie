import { BASE_URL } from '@/constants/app';

// JOV-16992, canon/PRODUCT.md#item-addresses. Only trusted, same-origin
// release and track paths may receive a credential. Keep timezone and
// eligibility imports out of this file so first-load marketing clients that
// only copy a path (for example /product/link-analytics) stay inside the JS
// ratchet.
export function resolveItemLink(path: string | undefined, key?: string | null) {
  if (!path || !/^\/[a-z0-9_.-]+\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)?$/i.test(path))
    return null;
  const parts = path.split('/');
  if (
    ['app', 'a', 'p', 'api', 'drop', 'r'].includes(parts[1]) ||
    parts.some(part => part === '.' || part === '..')
  )
    return null;
  const url = new URL(path, BASE_URL);
  const plain = url.href;
  if (key) url.searchParams.set('key', key);
  return { plain, copy: url.href };
}

export function merchItemPath(handle: string, assetId: string) {
  const id = assetId.replace(/^merch-/, '');
  const artist = handle.trim().toLowerCase();
  if (
    !/^[a-z0-9_.-]+$/.test(artist) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
  )
    return null;
  const path = '/' + artist + '/merch/' + id;
  return resolveItemLink(path) ? path : null;
}

/**
 * Network Safety
 *
 * SSRF protection utilities for validating network destinations.
 */

import { lookup } from 'node:dns/promises';
import { isPrivateIpAddress } from '@/lib/constants/url-safety';

export { isPrivateIpAddress };

/** Require every resolved address to be public. */
export async function isPrivateHostname(hostname: string): Promise<boolean> {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost')) return true;

  if (isPrivateIpAddress(lower)) return true;

  try {
    const results = await lookup(lower, { all: true });
    return results.some(result => isPrivateIpAddress(result.address));
  } catch {
    return true;
  }
}

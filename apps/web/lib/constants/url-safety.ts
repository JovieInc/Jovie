/**
 * Canonical low-level URL safety constants shared across validation surfaces.
 */

import ipaddr from 'ipaddr.js';

// IPv6 global unicast currently occupies 2000::/3.
const GLOBAL_UNICAST = new ipaddr.IPv6([0x2000, 0, 0, 0, 0, 0, 0, 0]);

export const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'local',
  'broadcasthost',
  'ip6-localhost',
  'ip6-loopback',
  '127.0.0.1',
  '::1',
]);

export const INTERNAL_DOMAIN_SUFFIXES = [
  '.internal',
  '.local',
  '.localhost',
  '.localdomain',
] as const;

export const METADATA_HOSTNAMES = new Set([
  '169.254.169.254', // NOSONAR (S1313) - SSRF protection: blocks AWS/GCP/Azure Instance Metadata Service endpoint
  'metadata.google.internal',
]);

/** Exclude non-public IP literals. Hostnames are checked separately. */
export function isPrivateIpAddress(hostname: string): boolean {
  if (!hostname.includes(':')) {
    return (
      ipaddr.IPv4.isValidFourPartDecimal(hostname) &&
      ipaddr.IPv4.parse(hostname).range() !== 'unicast'
    );
  }

  // URL.hostname brackets IPv6. A scope identifier does not change the address.
  const literal =
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;
  const [ip] = literal.split('%', 1);
  if (!ipaddr.IPv6.isValid(ip)) return false;
  const address = ipaddr.IPv6.parse(ip);
  return !(address.match(GLOBAL_UNICAST, 3) && address.range() === 'unicast');
}

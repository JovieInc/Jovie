/**
 * Network Safety
 *
 * SSRF protection utilities for validating network destinations.
 */

import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const NON_PUBLIC_IPV4_SUBNETS = [
  [[0, 0, 0, 0], 8],
  [[10, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10],
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16],
  [[172, 16, 0, 0], 12],
  [[192, 0, 0, 0], 24],
  [[192, 0, 2, 0], 24],
  [[192, 88, 99, 0], 24],
  [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15],
  [[198, 51, 100, 0], 24],
  [[203, 0, 113, 0], 24],
  [[224, 0, 0, 0], 4],
  [[240, 0, 0, 0], 4],
] as const;

const NON_PUBLIC_IPV6_SUBNETS = [
  [[], 3],
  [[0, 0, 0, 0, 0, 0xffff], 96],
  [[0x64, 0xff9b], 96],
  [[0x64, 0xff9b, 1], 48],
  [[0x100], 64],
  [[0x2001], 23],
  [[0x2001, 0xdb8], 32],
  [[0x2002], 16],
  [[0x3fff], 20],
  [[0x4000], 2],
  [[0x8000], 1],
] as const;

const nonPublicIpv4Addresses = new BlockList();
const nonPublicIpv6Addresses = new BlockList();
for (const [octets, prefix] of NON_PUBLIC_IPV4_SUBNETS) {
  nonPublicIpv4Addresses.addSubnet(octets.join('.'), prefix, 'ipv4');
}
for (const [hextets, prefix] of NON_PUBLIC_IPV6_SUBNETS) {
  const address = Array.from({ length: 8 }, (_, index) =>
    (hextets[index] ?? 0).toString(16)
  ).join(':');
  nonPublicIpv6Addresses.addSubnet(address, prefix, 'ipv6');
}

export class UnsafeNetworkAddressError extends TypeError {
  constructor(message = 'Network destination is not globally routable') {
    super(message);
    this.name = 'UnsafeNetworkAddressError';
  }
}

function normalizeIpLiteral(hostname: string): string {
  const trimmed = hostname.trim().toLowerCase();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Check if an IP address is private, reserved, or non-routable.
 * The historical name is retained for existing callers.
 */
export function isPrivateIpAddress(ip: string): boolean {
  const normalized = normalizeIpLiteral(ip);
  const version = isIP(normalized);
  if (version === 4) return nonPublicIpv4Addresses.check(normalized, 'ipv4');
  return version === 6 && nonPublicIpv6Addresses.check(normalized, 'ipv6');
}

/**
 * Resolve a hostname once and fail closed unless every answer is globally
 * routable. Callers must use the returned addresses to establish the socket;
 * resolving again would reintroduce a DNS-rebinding window.
 */
export async function resolvePublicAddresses(
  hostname: string
): Promise<LookupAddress[]> {
  const normalized = normalizeIpLiteral(hostname);
  if (
    !normalized ||
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.') ||
    normalized.includes('%')
  ) {
    throw new UnsafeNetworkAddressError();
  }

  const literalFamily = isIP(normalized);
  if (literalFamily) {
    if (isPrivateIpAddress(normalized)) {
      throw new UnsafeNetworkAddressError();
    }
    return [{ address: normalized, family: literalFamily }];
  }

  const results = await lookup(normalized, { all: true, verbatim: true });
  if (
    results.length === 0 ||
    results.some(
      result =>
        (result.family !== 4 && result.family !== 6) ||
        isPrivateIpAddress(result.address)
    )
  ) {
    throw new UnsafeNetworkAddressError();
  }

  return results;
}

/**
 * Check if a hostname resolves to a private IP address.
 */
export async function isPrivateHostname(hostname: string): Promise<boolean> {
  try {
    await resolvePublicAddresses(hostname);
    return false;
  } catch {
    return true;
  }
}

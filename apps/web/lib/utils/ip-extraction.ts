/**
 * Client IP extraction for server code.
 *
 * jov.ie is served by Vercel directly, with no other proxy in front. Vercel
 * sets x-vercel-forwarded-for, x-real-ip and x-forwarded-for at its edge, so
 * those are the only headers read here. Headers that belong to a proxy we do
 * not run pass through from the caller unchanged and must not be trusted.
 */

/**
 * Validate if a string is a valid IPv4 or IPv6 address
 */
export function isValidIP(ip: string): boolean {
  const ipv4AllowedPattern = /^[0-9.]+$/;
  const octets = ip.split('.');

  if (ipv4AllowedPattern.test(ip) && octets.length === 4) {
    const isValidIPv4 = octets.every(octet => {
      if (!octet || octet.length > 3) {
        return false;
      }
      const value = Number(octet);
      return Number.isInteger(value) && value >= 0 && value <= 255;
    });

    if (isValidIPv4) {
      return true;
    }
  }

  return isValidIPv6(ip);
}

function isValidIPv6(ip: string): boolean {
  const ipv6AllowedPattern = /^[0-9a-fA-F:]+$/;
  const segmentPattern = /^[0-9a-fA-F]{1,4}$/;

  if (!ipv6AllowedPattern.test(ip)) {
    return false;
  }

  if (ip.includes('::')) {
    if (ip.indexOf('::') !== ip.lastIndexOf('::')) {
      return false;
    }

    const [left, right] = ip.split('::');
    const leftParts = left ? left.split(':') : [];
    const rightParts = right ? right.split(':') : [];

    if (
      leftParts.some(part => !segmentPattern.test(part)) ||
      rightParts.some(part => !segmentPattern.test(part))
    ) {
      return false;
    }

    return leftParts.length + rightParts.length < 8;
  }

  const parts = ip.split(':');
  if (parts.length !== 8) {
    return false;
  }

  return parts.every(part => segmentPattern.test(part));
}

/** Headers the deployment platform sets, most specific first. */
const PLATFORM_IP_HEADERS = [
  'x-vercel-forwarded-for',
  'x-real-ip',
  'x-forwarded-for',
] as const;

/**
 * Extract the client IP from platform-set headers.
 *
 * @returns A valid IP, or 'unknown' so rate limits still share one bucket.
 */
export function extractClientIP(headers: Pick<Headers, 'get'>): string {
  for (const name of PLATFORM_IP_HEADERS) {
    // Forwarded headers can list several hops; the first is the client.
    const ip = headers.get(name)?.split(',')[0].trim();
    if (ip && isValidIP(ip)) return ip;
  }
  return 'unknown';
}

/**
 * Extract client IP from request object (compatibility wrapper)
 *
 * @param request - Request object with headers property
 * @returns Valid IP address or 'unknown'
 */
export function extractClientIPFromRequest(request: {
  headers: Headers;
}): string {
  return extractClientIP(request.headers);
}

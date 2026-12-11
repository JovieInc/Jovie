/**
 * Remote avatar source policy.
 *
 * Kept out of the onboarding `'use server'` action so the scheme and host rules
 * are unit-testable, and so plain HTTP plus loopback hosts can never be
 * fetched by a deployed environment.
 */

import { isAllowedAvatarHostname } from './avatar-hosts';

/** Hosts only a local development machine can serve. */
const DEVELOPMENT_ONLY_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'] as const;

export interface AvatarHostPolicyInput {
  readonly appUrl: string | undefined;
  readonly profileHostname: string | undefined;
  readonly isProduction: boolean;
}

/**
 * Builds the set of hostnames a remote avatar may be fetched from:
 * - The hostname from NEXT_PUBLIC_APP_URL (e.g. jov.ie)
 * - The normalized NEXT_PUBLIC_PROFILE_HOSTNAME
 * - Loopback names, only outside production
 *
 * OAuth provider hostnames come from the canonical CDN registry and are
 * checked separately by isAllowedAvatarHostname.
 */
export function buildAvatarAllowedHostnames(
  input: AvatarHostPolicyInput
): Set<string> {
  const allowed = new Set<string>();

  if (!input.isProduction) {
    for (const hostname of DEVELOPMENT_ONLY_HOSTNAMES) {
      allowed.add(hostname);
    }
  }

  if (input.appUrl) {
    try {
      allowed.add(new URL(input.appUrl).hostname);
    } catch {
      // Invalid URL, skip
    }
  }

  // Normalize in case the configured value includes a protocol or port.
  if (input.profileHostname) {
    const hostname = input.profileHostname.replace(
      /^[a-z][a-z0-9+.-]*:\/\//i,
      ''
    );
    try {
      allowed.add(new URL(`https://${hostname}`).hostname);
    } catch {
      // Already a bare hostname — use as-is
      allowed.add(hostname);
    }
  }

  return allowed;
}

export interface AvatarSourceInput extends AvatarHostPolicyInput {
  readonly imageUrl: string;
}

/**
 * Validates and normalizes a remote avatar image URL to prevent SSRF.
 * HTTPS is required in production; HTTP and loopback hosts are development
 * conveniences only.
 */
export function resolveAvatarImageUrl(input: AvatarSourceInput): string {
  let url: URL;
  try {
    url = new URL(input.imageUrl);
  } catch {
    throw new TypeError('Invalid avatar image URL');
  }

  const schemeAllowed =
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && !input.isProduction);
  if (!schemeAllowed) {
    throw new TypeError('Invalid avatar image URL protocol');
  }

  const allowedHostnames = buildAvatarAllowedHostnames(input);
  if (
    !allowedHostnames.has(url.hostname) &&
    !isAllowedAvatarHostname(url.hostname)
  ) {
    throw new TypeError('Avatar image host is not allowed');
  }

  return url.toString();
}

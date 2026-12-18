/**
 * Avatar Hosting Flow
 *
 * Handles copying external avatar images to Vercel Blob storage
 * with proper validation, optimization, and SSRF protection.
 *
 * Extracted to reduce cognitive complexity of the creator-ingest route.
 */

import { put as uploadBlob } from '@vercel/blob';
import {
  getBlobCommandOptions,
  isBlobStorageConfigured,
} from '@/lib/blob-config';
import {
  BLOCKED_HOSTNAMES,
  INTERNAL_DOMAIN_SUFFIXES,
  isPrivateIpAddress,
  METADATA_HOSTNAMES,
} from '@/lib/constants/url-safety';
import { captureWarning } from '@/lib/error-tracking';
import { validateMagicBytes } from '@/lib/images/validate-magic-bytes';
import { downloadImage } from '@/lib/ingestion/avatar/http-client';
import { maybeCopyIngestionAvatarFromLinks } from '@/lib/ingestion/magic-profile-avatar';
import { withTimeout } from '@/lib/resilience/primitives';
import { logger } from '@/lib/utils/logger';

const AVATAR_DOWNLOAD_TIMEOUT_MS = 10_000;

/**
 * Validate that a URL is safe for external fetching (SSRF protection).
 *
 * @param input - URL string to validate
 * @returns true if the URL is safe to fetch, false otherwise
 */
export function isSafeExternalHttpsUrl(input: string): boolean {
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'https:') return false;

    const hostname = parsed.hostname.toLowerCase();
    if (hostname.includes('%')) return false; // Reject IPv6 zone identifiers.
    if (BLOCKED_HOSTNAMES.has(hostname)) return false;
    if (INTERNAL_DOMAIN_SUFFIXES.some(suffix => hostname.endsWith(suffix))) {
      return false;
    }
    if (METADATA_HOSTNAMES.has(hostname)) return false;

    // Block IP literals and link-local/private ranges explicitly (defense-in-depth).
    if (isPrivateIpAddress(hostname)) return false;

    // Keep a narrow check for additional IPv6 link-local forms that aren't
    // captured by the canonical private-IP patterns above.
    if (hostname.includes(':') && /^fe[89ab]/i.test(hostname)) return false;

    return true;
  } catch {
    return false;
  }
}

/**
 * Copy an external avatar image to Vercel Blob storage.
 *
 * Performs validation, optimization (resize up to 1536x1536 with no upscaling,
 * convert to AVIF at quality 80), and uploads to blob storage.
 *
 * @param sourceUrl - External URL of the avatar image
 * @param handle - Creator handle (used in the blob path)
 * @returns Hosted blob URL, or null if copy failed
 */
export async function copyAvatarToBlob(
  sourceUrl: string,
  handle: string
): Promise<string | null> {
  if (!isBlobStorageConfigured()) {
    logger.warn('Skipping avatar copy: Vercel Blob storage is not configured');
    return null;
  }

  if (!isSafeExternalHttpsUrl(sourceUrl)) {
    logger.warn('Skipping avatar copy: unsafe avatar URL', {
      sourceUrl,
      handle,
    });
    return null;
  }

  try {
    // Invariant: every external avatar fetch goes through
    // `@/lib/ingestion/avatar/http-client`. It enforces the HTTPS-only check,
    // DNS resolution against private ranges, manual redirects with per-hop
    // protocol and DNS re-validation, a streaming byte cap, and the
    // content-type allowlist. Never fetch an avatar URL with a bare `fetch`
    // here: hostname-string checks alone let a public host redirect to
    // `http://` or to an internal/metadata address.
    const { buffer, contentType } = await withTimeout(
      downloadImage(sourceUrl),
      {
        timeoutMs: AVATAR_DOWNLOAD_TIMEOUT_MS,
        context: 'Ingestion avatar download',
      }
    );

    if (!validateMagicBytes(buffer, contentType)) {
      throw new SyntaxError('Magic bytes validation failed');
    }

    const sharp = (await import('sharp')).default;
    const baseImage = sharp(buffer, { failOn: 'none' })
      .rotate()
      .withMetadata({ orientation: undefined });

    const optimized = await baseImage
      .resize({
        width: 1536,
        height: 1536,
        fit: 'cover',
        position: 'centre',
        withoutEnlargement: true,
      })
      .toColourspace('srgb')
      .avif({ quality: 80, effort: 4 })
      .toBuffer();

    // Use a deterministic path keyed by handle so re-uploads overwrite
    // the same blob instead of creating orphaned files at new UUID paths.
    const path = `avatars/ingestion/${handle}/avatar.avif`;

    const blob = await uploadBlob(path, optimized, {
      access: 'public',
      ...getBlobCommandOptions(),
      contentType: 'image/avif',
      cacheControlMaxAge: 60 * 60 * 24 * 365,
      addRandomSuffix: false,
    });

    if (!blob?.url) {
      throw new SyntaxError('Blob upload returned no URL');
    }

    return blob.url;
  } catch (error) {
    logger.warn('Failed to copy avatar to blob', {
      sourceUrl,
      handle,
      error,
    });
    await captureWarning('Failed to copy avatar to blob', error, {
      sourceUrl,
      handle,
    });
    return null;
  }
}

/**
 * Resolve the best hosted avatar URL from extraction data.
 *
 * Tries the profile's avatar URL first, then falls back to extracting
 * an avatar from the discovered links.
 *
 * @param handle - Creator handle
 * @param extraction - Extracted profile data with potential avatar URL and links
 * @returns Hosted avatar URL, or null if no avatar could be obtained
 */
export async function resolveHostedAvatarUrl(
  handle: string,
  extraction: { avatarUrl?: string | null; links: Array<{ url?: string }> }
): Promise<string | null> {
  const externalAvatarUrl = extraction.avatarUrl?.trim() || null;

  const hostedAvatarUrlFromProfile = externalAvatarUrl
    ? await copyAvatarToBlob(externalAvatarUrl, handle)
    : null;

  const hostedAvatarUrlFromLinks = hostedAvatarUrlFromProfile
    ? null
    : await maybeCopyIngestionAvatarFromLinks({
        handle,
        links: extraction.links
          .map(link => link.url)
          .filter((url): url is string => typeof url === 'string'),
      });

  return hostedAvatarUrlFromProfile ?? hostedAvatarUrlFromLinks;
}

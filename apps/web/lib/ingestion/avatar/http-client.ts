/**
 * HTTP Client
 *
 * Safe HTTP client utilities for downloading avatar images.
 */

import {
  AVATAR_MAX_FILE_SIZE_BYTES,
  SUPPORTED_IMAGE_MIME_TYPES_SET,
  type SupportedImageMimeType,
} from '@/lib/images/config';
import { validateMagicBytes } from '@/lib/images/validate-magic-bytes';
import { fetchPinnedHttps } from '@/lib/ingestion/safe-fetch';
import { DOWNLOAD_TIMEOUT_MS, MAX_REDIRECTS } from './constants';
import type { DownloadedImage } from './types';

/**
 * Sanitize and validate an HTTPS URL.
 */
export function sanitizeHttpsUrl(
  candidate: string | null | undefined
): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(
      trimmed.startsWith('http') ? trimmed : `https://${trimmed}`
    );
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Derive a filename from a URL.
 */
export function deriveFilenameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const last = parsed.pathname.split('/').filter(Boolean).at(-1);
    if (last && last.length <= 128) return last;
    return 'remote-avatar';
  } catch {
    return 'remote-avatar';
  }
}

/**
 * Validate content-length header against max bytes limit.
 * Throws if content-length exceeds the limit.
 */
function validateContentLength(response: Response, maxBytes: number): void {
  const contentLengthHeader = response.headers.get('content-length');
  if (!contentLengthHeader) return;
  const contentLength = Number(contentLengthHeader);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new TypeError('Response too large');
  }
}

async function cancelResponseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The security decision is already made; cancellation is best effort.
  }
}

/**
 * Read response body with size limit.
 */
export async function readResponseBytesWithLimit(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  try {
    validateContentLength(response, maxBytes);
  } catch (error) {
    await cancelResponseBody(response);
    throw error;
  }

  if (!response.body) {
    throw new TypeError('Response body is unavailable');
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      received += value.byteLength;
      if (received > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Preserve the response-size error if cancellation also fails.
        }
        throw new TypeError('Response too large');
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(
    chunks.map(chunk => Buffer.from(chunk)),
    received
  );
}

/**
 * Fetch with manual redirect handling for SSRF protection.
 */
export async function fetchWithRedirects(
  initialUrl: string,
  options: {
    /** Abort signal covering the whole chain; defaults to `timeoutMs`. */
    signal?: AbortSignal;
    timeoutMs?: number;
    maxBytes?: number;
    /**
     * Caller-owned host policy applied to every hop. A redirect that fails it
     * is refused before the next request, so a chain cannot leave the set the
     * caller allowlisted (DSP CDNs, provider image hosts).
     */
    isAllowedUrl?: (url: string) => boolean;
  }
): Promise<{ response: Response; finalUrl: string }> {
  const signal =
    options.signal ??
    AbortSignal.timeout(options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS);
  let current = initialUrl;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const res = await fetchPinnedHttps(current, {
      signal,
      headers: {
        Accept: 'image/*,*/*;q=0.8',
        'User-Agent': 'jovie-link-ingestion/1.0 (+https://jov.ie)',
      },
    });

    const isRedirect = res.status >= 300 && res.status < 400;
    if (isRedirect) {
      const location = res.headers.get('location');
      await cancelResponseBody(res);
      if (!location) {
        throw new TypeError('Invalid redirect response');
      }
      const next = new URL(location, current).toString();
      const parsed = new URL(next);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        throw new TypeError('Invalid redirect URL');
      }
      if (options.isAllowedUrl && !options.isAllowedUrl(parsed.toString())) {
        throw new TypeError('Redirect host not allowed');
      }
      current = parsed.toString();
      continue;
    }

    return { response: res, finalUrl: current };
  }

  throw new TypeError('Too many redirects');
}

/**
 * Download an image with validation.
 */
export async function downloadImage(
  imageUrl: string,
  options: { timeoutMs?: number } = {}
): Promise<DownloadedImage> {
  const parsed = new URL(imageUrl);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new TypeError('Invalid image URL');
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS
  );

  try {
    const { response, finalUrl } = await fetchWithRedirects(imageUrl, {
      signal: controller.signal,
    });

    if (!response.ok) {
      await cancelResponseBody(response);
      throw new Error(`Image download failed: ${response.status}`);
    }

    const contentTypeHeader = response.headers
      .get('content-type')
      ?.split(';')[0]
      ?.trim()
      .toLowerCase();

    if (!contentTypeHeader) {
      await cancelResponseBody(response);
      throw new TypeError('Unsupported image content type');
    }

    if (!SUPPORTED_IMAGE_MIME_TYPES_SET.has(contentTypeHeader)) {
      await cancelResponseBody(response);
      throw new TypeError('Unsupported image content type');
    }

    const contentType = contentTypeHeader as SupportedImageMimeType;

    const buffer = await readResponseBytesWithLimit(
      response,
      AVATAR_MAX_FILE_SIZE_BYTES
    );
    if (!validateMagicBytes(buffer, contentType)) {
      throw new TypeError('Invalid image bytes');
    }

    return {
      buffer,
      contentType,
      filename: deriveFilenameFromUrl(finalUrl),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

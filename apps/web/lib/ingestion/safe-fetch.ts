import 'server-only';

import type { LookupAddress } from 'node:dns';
import { request as requestHttps } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { resolvePublicAddresses } from './avatar/network-safety';

const FORBIDDEN_FORWARD_HEADERS = new Set([
  'authorization',
  'cookie',
  'host',
  'proxy-authorization',
]);

export interface PinnedHttpsFetchOptions {
  headers?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
}

function validateUrl(candidate: string): URL {
  const parsed = new URL(candidate);
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.hostname.endsWith('.') ||
    parsed.hostname.includes('%')
  ) {
    throw new TypeError('Invalid HTTPS URL');
  }
  return parsed;
}

function validateHeaders(
  headers: Readonly<Record<string, string>> | undefined
): void {
  for (const name of Object.keys(headers ?? {})) {
    if (FORBIDDEN_FORWARD_HEADERS.has(name.toLowerCase())) {
      throw new TypeError(`Unsafe outbound header: ${name}`);
    }
  }
}

function toHeaders(
  rawHeaders: Readonly<Record<string, string | string[] | undefined>>
): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(rawHeaders)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else if (value !== undefined) {
      headers.append(name, value);
    }
  }
  return headers;
}

function requestPinnedAddress(
  url: URL,
  address: LookupAddress,
  options: PinnedHttpsFetchOptions
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const request = requestHttps(
      {
        protocol: 'https:',
        // Connect to the validated address directly. Host and SNI retain the
        // original hostname for virtual hosting and certificate validation.
        hostname: address.address,
        family: address.family,
        port: url.port ? Number(url.port) : undefined,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { Host: url.host, ...options.headers },
        signal: options.signal,
        servername: isIP(hostname) ? undefined : hostname,
        agent: false,
      },
      incoming => {
        try {
          const status = incoming.statusCode;
          if (!status) {
            incoming.destroy();
            reject(new Error('HTTPS response omitted a status code'));
            return;
          }

          const bodyless = status === 204 || status === 205 || status === 304;
          const body = bodyless
            ? null
            : (Readable.toWeb(incoming) as ReadableStream<Uint8Array>);
          if (bodyless) incoming.resume();

          resolve(
            new Response(body, {
              status,
              statusText: incoming.statusMessage ?? '',
              headers: toHeaders(incoming.headers),
            })
          );
        } catch (error) {
          incoming.destroy();
          reject(error);
        }
      }
    );

    request.once('error', reject);
    request.end();
  });
}

/**
 * Perform one HTTPS GET without following redirects. DNS is resolved exactly
 * once, every answer must be globally routable, and each connection attempt is
 * pinned to an address from that validated answer set.
 */
export async function fetchPinnedHttps(
  candidate: string,
  options: PinnedHttpsFetchOptions = {}
): Promise<Response> {
  const url = validateUrl(candidate);
  validateHeaders(options.headers);
  const addresses = await resolvePublicAddresses(url.hostname);
  let lastError: unknown;

  for (const address of addresses) {
    try {
      return await requestPinnedAddress(url, address, options);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('HTTPS request failed for every resolved address');
}

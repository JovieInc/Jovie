import 'server-only';
import { lookup } from 'node:dns/promises';
import type { IncomingMessage } from 'node:http';
import { get } from 'node:https';
import { isIP } from 'node:net';
import { domainToUnicode } from 'node:url';
import { isPrivateIpAddress } from '@/lib/constants/url-safety';
import { boundedFetch } from '@/lib/http/bounded-fetch';
import { validateSocialLinkUrl } from '@/lib/utils/url-validation';

const FEED =
  'https://cdn.jsdelivr.net/gh/phishdestroy/destroylist@main/rootlist/formats/primary_active/hosts.txt';
const CHECK_INTERVAL = 60 * 60 * 1000;
const MAX_REDIRECTS = 4;
const MAX_PAGE_BYTES = 512 * 1024;
const UNAVAILABLE = "We couldn't check this link. It's private. Try again.";
const UNSAFE = 'This address is not safe to open.';
const FILE =
  'This link downloads a program or archive. Link to a page instead.';
const BRANDS = [
  'spotify.com',
  'apple.com',
  'youtube.com',
  'soundcloud.com',
  'instagram.com',
  'tiktok.com',
  'bandcamp.com',
  'jov.ie',
];
const DOWNLOAD =
  /\.(?:exe|dmg|pkg|bat|cmd|msi|scr|ps1|apk|iso|zip|rar|7z|tar|gz)(?:$|[/?#;"'\s])/i;

type Feed = { hosts: Set<string>; publishedAt: string };
let current: Promise<Feed> | undefined;
let refreshAt = 0;

async function loadFeed(): Promise<Feed> {
  const hosts = new Set<string>();
  let publishedAt = '';
  await boundedFetch(FEED, {
    timeoutMs: 5_000,
    redirect: 'error',
    cache: 'no-store',
    consumeResponseBody: async response => {
      if (!response.ok || !response.body) throw new Error('No list');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
          if (text.length > 16 * 1024 * 1024) throw new Error('List too large');
        }
      } finally {
        await reader.cancel();
      }
      const header =
        /^# Destroylist .*? \| ([\d,]+) domains \| (\d{4}-\d\d-\d\d \d\d:\d\d) UTC/m.exec(
          text
        );
      if (!header) throw new Error('Missing list date');
      publishedAt = new Date(
        `${header[2].replace(' ', 'T')}:00Z`
      ).toISOString();
      for (const line of text.split('\n')) {
        const host =
          /^(?:0\.0\.0\.0|127\.0\.0\.1)\s+([\w.-]+\.[\w-]+)\s*(?:#.*)?$/.exec(
            line
          )?.[1];
        if (host) hosts.add(host.toLowerCase());
      }
      if (hosts.size < Number(header[1].replaceAll(',', '')))
        throw new Error('Incomplete list');
    },
  });
  if (hosts.size < 100) throw new Error('Incomplete list');
  return { hosts, publishedAt };
}

function getFeed() {
  if (!current || Date.now() >= refreshAt) {
    refreshAt = Date.now() + CHECK_INTERVAL;
    current = loadFeed().catch(error => {
      refreshAt = Date.now() + 30_000;
      throw error;
    });
  }
  return current;
}

export async function getLinkSafetyListDate() {
  return getFeed().then(
    list => list.publishedAt,
    () => null
  );
}

function looksLikeBrand(host: string) {
  const folded = domainToUnicode(host)
    .normalize('NFKD')
    .toLowerCase()
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/[0оο]/g, 'o')
    .replaceAll(/[1lіι]/g, 'i')
    .replaceAll(/[аα]/g, 'a')
    .replaceAll(/[еε]/g, 'e')
    .replaceAll(/[ѕ5]/g, 's')
    .replaceAll(/[рρ]/g, 'p')
    .replaceAll(/[уγ]/g, 'y')
    .replaceAll('т', 't');
  return BRANDS.some(brand => {
    if (host === brand || host.endsWith(`.${brand}`)) return false;
    const name = brand === 'jov.ie' ? 'jovie' : brand.split('.')[0];
    const target = name.replaceAll('l', 'i');
    return folded
      .split('.')
      .some(
        label =>
          label.split('-').includes(target) ||
          label.replaceAll('-', '') === target ||
          (target.length > 5 && label.includes(target))
      );
  });
}

function blockedReason(url: URL) {
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !host.includes('.') ||
    host.endsWith('.') ||
    isIP(host) ||
    host.startsWith('[') ||
    !validateSocialLinkUrl(url.href).valid
  )
    return UNSAFE;
  if (looksLikeBrand(host))
    return 'This address looks like another site. Check the spelling.';
  if (DOWNLOAD.test(decodeURIComponent(url.pathname + url.search))) return FILE;
  return null;
}

async function openPage(url: URL, signal: AbortSignal) {
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(ip => isPrivateIpAddress(ip.address)))
    return null;
  signal.throwIfAborted();
  return new Promise<IncomingMessage>((resolve, reject) => {
    get(
      {
        hostname: addresses[0].address,
        servername: url.hostname,
        path: url.pathname + url.search,
        headers: { Host: url.hostname, 'User-Agent': 'JovieLinkChecker/1.0' },
        signal,
        agent: false,
      },
      resolve
    ).on('error', reject);
  });
}

export type SafeLinkResult =
  | { ok: true; finalUrl: string; status: number; html: string }
  | { ok: false; reason: string };

async function readPage(response: IncomingMessage) {
  if (
    !/^(?:text\/(?:html|plain)|application\/xhtml\+xml)\b/i.test(
      response.headers['content-type'] ?? ''
    )
  )
    return '';
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > MAX_PAGE_BYTES) throw new Error('Page too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

interface LinkCheckOptions {
  beforeRequest?: (url: URL) => Promise<boolean>;
  readBody?: boolean;
}

async function followLink(
  raw: string,
  options: LinkCheckOptions,
  signal: AbortSignal
): Promise<SafeLinkResult> {
  const seen = new Set<string>();
  try {
    let url = new URL(raw);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      signal.throwIfAborted();
      const reason = blockedReason(url);
      if (reason) return { ok: false, reason };
      if (seen.has(url.href)) break;
      seen.add(url.href);
      const { hosts } = await getFeed();
      const labels = url.hostname.split('.');
      if (labels.some((_, i) => hosts.has(labels.slice(i).join('.'))))
        return { ok: false, reason: UNSAFE };
      signal.throwIfAborted();
      if (
        options.beforeRequest &&
        !(await options.beforeRequest(new URL(url)))
      ) {
        return { ok: false, reason: 'This page does not allow a check.' };
      }
      signal.throwIfAborted();
      const response = await openPage(url, signal);
      if (!response) return { ok: false, reason: UNSAFE };
      try {
        const status = response.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          if (!response.headers.location) break;
          url = new URL(response.headers.location, url);
          continue;
        }
        if (
          DOWNLOAD.test(response.headers['content-disposition'] ?? '') ||
          /application\/(?:octet-stream|x-msdownload|zip)/i.test(
            response.headers['content-type'] ?? ''
          )
        ) {
          return { ok: false, reason: FILE };
        }
        return {
          ok: true,
          finalUrl: url.href,
          status,
          html: options.readBody === false ? '' : await readPage(response),
        };
      } finally {
        response.destroy();
      }
    }
    return { ok: false, reason: 'Too many redirects. Use the final address.' };
  } catch {
    return { ok: false, reason: UNAVAILABLE };
  }
}

export async function fetchSafeLink(
  raw: string,
  options: LinkCheckOptions = {}
): Promise<SafeLinkResult> {
  const controller = new AbortController();
  const deadline = Promise.withResolvers<SafeLinkResult>();
  const timer = setTimeout(() => {
    controller.abort();
    deadline.resolve({ ok: false, reason: UNAVAILABLE });
  }, 12_000);
  try {
    return await Promise.race([
      followLink(raw, options, controller.signal),
      deadline.promise,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

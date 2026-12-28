/**
 * Paced, cached provider reads for the corpus builder (JOV-18069).
 *
 * A 429, a 503, a Deezer 403 and a Deezer quota body (HTTP 200, error code 4)
 * are refusals. They are retried and never cached.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deezerFeedAllowed } from '../../apps/web/lib/music-resolver/parity/permissions.ts';
import {
  deezerRefusalDetail,
  isDeezerQuota,
  isProviderRefusal,
  MAX_REFUSAL_ATTEMPTS,
  paceCorpusHost,
  retryDelayMs,
} from './provider-retry.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const CACHE = path.join(ROOT, '.cache/smart-link-eval/corpus');
const USER_AGENT = 'Jovie/1.0.0 (https://jov.ie)';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function getJson(rawUrl) {
  if (new URL(rawUrl).hostname === 'api.deezer.com' && !deezerFeedAllowed())
    throw new Error('Deezer corpus not checked');
  const key = createHash('sha256').update(rawUrl).digest('hex');
  const file = path.join(CACHE, `${key}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const host = new URL(rawUrl).hostname;
  for (let attempt = 1; attempt <= MAX_REFUSAL_ATTEMPTS; attempt += 1) {
    await paceCorpusHost(host);
    let response;
    try {
      response = await fetch(rawUrl, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      if (attempt === MAX_REFUSAL_ATTEMPTS) throw error;
      await sleep(retryDelayMs(attempt, null));
      continue;
    }
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (
      host === 'api.deezer.com' &&
      (response.status === 403 || isDeezerQuota(body))
    ) {
      console.error(
        deezerRefusalDetail(rawUrl, response.status, response.headers, text)
      );
      if (attempt === MAX_REFUSAL_ATTEMPTS) break;
      await sleep(retryDelayMs(attempt, response.headers.get('retry-after')));
      continue;
    }
    if (isProviderRefusal(response.status)) {
      if (attempt === MAX_REFUSAL_ATTEMPTS) break;
      await sleep(retryDelayMs(attempt, response.headers.get('retry-after')));
      continue;
    }
    if (response.status !== 404 && body === null) {
      throw new Error(
        `${rawUrl}: provider returned non-JSON (${response.status})`
      );
    }
    const stored = response.status === 404 ? { notFound: true } : body;
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(stored));
    return stored;
  }
  throw new Error(`${rawUrl}: provider kept refusing (429/503)`);
}

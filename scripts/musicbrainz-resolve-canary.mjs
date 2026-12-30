#!/usr/bin/env node
/**
 * Production canary for a silent MusicBrainz drop on public resolve.
 * One known ISRC. A url-rel, a recording id, or degraded is a pass.
 * Deezer and Spotify alone, with mbid null and no degraded entry, fails.
 */
import { readFileSync } from 'node:fs';

import { musicBrainzSilentDrop } from './lib/musicbrainz-resolve-canary.mjs';

const ISRC = 'USSM19922508';
const DEFAULT_ORIGIN = 'https://jov.ie';

function arg(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function loadBody() {
  const file = arg('--body');
  if (file) return JSON.parse(readFileSync(file, 'utf8'));
  const origin = (arg('--origin') ?? DEFAULT_ORIGIN).replace(/\/$/, '');
  const response = await fetch(`${origin}/api/v1/music/resolve`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ kind: 'track', input: ISRC }),
    signal: AbortSignal.timeout(45_000),
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    console.error(
      `resolve ${ISRC} failed HTTP ${response.status} ${JSON.stringify(body.error ?? {})}`
    );
    process.exit(1);
  }
  return body;
}

const body = await loadBody();
const drop = musicBrainzSilentDrop(body);
if (drop) {
  const providers =
    (body.links ?? []).map(link => link.provider).join(',') || 'none';
  console.error(
    `${drop}: ${ISRC} resolved with providers ${providers}, mbid ${body.mbid ?? 'null'}, no degraded signal`
  );
  process.exit(1);
}
const signal = body.degraded?.find(item => item.source === 'musicbrainz');
console.log(
  signal
    ? `musicbrainz degraded: ${signal.reason}`
    : `musicbrainz present: mbid ${body.mbid ?? 'null'}`
);

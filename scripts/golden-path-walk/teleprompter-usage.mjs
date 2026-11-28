#!/usr/bin/env node
// Studio usage readout: how many creators save studio takes, and how
// recently. Counts only; it prints no owner id, title or URL. The studio's
// funnel events go to Google Analytics alone, so saved takes in Blob are the
// first-party usage signal the "let products die" call reads.
//
//   BLOB_READ_WRITE_TOKEN=… node scripts/golden-path-walk/teleprompter-usage.mjs
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = process.env.WEB_ROOT ?? resolve(HERE, '../../apps/web');
const require = createRequire(join(WEB, 'package.json'));
// Resolved from apps/web at runtime (createRequire above); a variable keeps the
// scripts typecheck from resolving it against the repo root.
const BLOB_MODULE = '@vercel/blob';
const { list } = require(BLOB_MODULE);

const PREFIX = 'jovie/teleprompter/takes/';
const DAY = 86_400_000;

export function summarizeTakes(blobs, now = Date.now()) {
  const owners = new Map();
  for (const blob of blobs) {
    // Videos only: a take's JSON sidecar is rewritten when it is kept.
    if (blob.pathname.endsWith('.json')) continue;
    const owner = blob.pathname.slice(PREFIX.length).split('/')[0];
    const at = new Date(blob.uploadedAt).getTime();
    const times = owners.get(owner) ?? [];
    times.push(at);
    owners.set(owner, times);
  }
  const all = [...owners.values()].flat();
  const within = days => all.filter(at => now - at <= days * DAY).length;
  const ownersWithin = days =>
    [...owners.values()].filter(times =>
      times.some(at => now - at <= days * DAY)
    ).length;
  return {
    owners: owners.size,
    ownersWithRepeatTakes: [...owners.values()].filter(t => t.length > 1)
      .length,
    takes: all.length,
    takesLast7Days: within(7),
    takesLast30Days: within(30),
    ownersLast7Days: ownersWithin(7),
    ownersLast30Days: ownersWithin(30),
    lastTakeAt: all.length ? new Date(Math.max(...all)).toISOString() : null,
  };
}

async function main() {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is required');
  const blobs = [];
  let cursor;
  do {
    const page = await list({
      prefix: PREFIX,
      limit: 1000,
      token,
      ...(cursor ? { cursor } : {}),
    });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  process.stdout.write(`${JSON.stringify(summarizeTakes(blobs), null, 2)}\n`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();

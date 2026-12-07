import assert from 'node:assert/strict';
import test from 'node:test';

import { fingerprintObservabilityReport } from '../../../scripts/lib/observability-fingerprint.mjs';
import { readBoundedRequestText } from '../../mesh-hub/src/bounded-request-text.ts' with {
  type: 'javascript',
};
import worker, {
  MAX_INGEST_BODY_BYTES,
  recordOccurrence,
  shouldAcceptClientSample,
  verifySignature,
} from './index.ts' with { type: 'javascript' };
import { parseObservabilityReport } from './report.ts' with {
  type: 'javascript',
};

class MemoryKV {
  constructor() {
    this.store = new Map();
  }

  async get(key, type) {
    const value = this.store.get(key);
    if (!value) {
      return null;
    }

    return type === 'json' ? JSON.parse(value) : value;
  }

  async put(key, value) {
    this.store.set(key, value);
  }
}

async function ingestSignature(body, secret) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${secret}:${body}`)
  );
  return `sha256=${[...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')}`;
}

test('parseObservabilityReport rejects invalid payloads', () => {
  assert.equal(parseObservabilityReport(null), null);
  assert.equal(parseObservabilityReport({ platform: 'ios' }), null);
});

test('parseObservabilityReport accepts MetricKit-style crash payload', () => {
  const report = parseObservabilityReport({
    platform: 'ios',
    kind: 'crash',
    title: 'EXC_BREAKPOINT',
    message: 'Fatal error',
    release: 'ie.jov.Jovie@1.0+42',
    environment: 'production',
    stacktrace: 'AppState.swift:120 in completeLaunch',
    sampled: true,
  });

  assert.deepEqual(report, {
    platform: 'ios',
    kind: 'crash',
    title: 'EXC_BREAKPOINT',
    message: 'Fatal error',
    release: 'ie.jov.Jovie@1.0+42',
    environment: 'production',
    stacktrace: 'AppState.swift:120 in completeLaunch',
    occurred_at: undefined,
    metadata: undefined,
  });
});

test('shouldAcceptClientSample honors client-side sampling flag', () => {
  assert.equal(shouldAcceptClientSample({ sampled: false }), false);
  assert.equal(shouldAcceptClientSample({ sampled: true }), true);
});

test('recordOccurrence batches occurrences before dispatch cooldown elapses', async () => {
  const kv = new MemoryKV();
  const fingerprint = fingerprintObservabilityReport({
    platform: 'ios',
    kind: 'crash',
    title: 'EXC_BREAKPOINT',
    message: 'Fatal error',
    release: 'ie.jov.Jovie@1.0+42',
    stacktrace: 'AppState.swift:120 in completeLaunch',
  });
  const now = 1_700_000_000_000;

  const first = await recordOccurrence(kv, fingerprint, 60_000, now);
  const second = await recordOccurrence(kv, fingerprint, 60_000, now + 1_000);
  const third = await recordOccurrence(kv, fingerprint, 60_000, now + 120_000);

  assert.equal(first.shouldDispatch, true);
  assert.equal(first.occurrenceDelta, 1);
  assert.equal(second.shouldDispatch, false);
  assert.equal(second.pendingOccurrences, 1);
  assert.equal(third.shouldDispatch, true);
  assert.equal(third.occurrenceDelta, 2);
});

test('verifySignature validates ingest HMAC without exposing GitHub token', async () => {
  const body = JSON.stringify({
    platform: 'ios',
    kind: 'crash',
    title: 'EXC_BREAKPOINT',
    release: 'ie.jov.Jovie@1.0+42',
  });
  const secret = 'ingest-only-secret';

  const signature = await ingestSignature(body, secret);

  assert.equal(await verifySignature(body, signature, secret), true);
  assert.equal(await verifySignature(body, 'sha256=deadbeef', secret), false);
});

test('ingest rejects malformed signature headers without reading the body', async () => {
  for (const signature of [null, 'sha256=deadbeef']) {
    let pulled = false;
    const body = new ReadableStream(
      {
        pull() {
          pulled = true;
          throw new Error('body must not be read');
        },
      },
      { highWaterMark: 0 }
    );
    const response = await worker.fetch(
      new Request('https://observability.test/ingest', {
        method: 'POST',
        body,
        duplex: 'half',
        headers: signature
          ? { 'x-observability-signature': signature }
          : undefined,
      }),
      { INGEST_HMAC_SECRET: 'ingest-only-secret' }
    );

    assert.equal(response.status, 401);
    assert.equal(pulled, false);
  }
});

test('ingest cancels a streamed body immediately above its byte limit', async () => {
  let canceled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(MAX_INGEST_BODY_BYTES + 1));
    },
    cancel() {
      canceled = true;
    },
  });
  const response = await worker.fetch(
    new Request('https://observability.test/ingest', {
      method: 'POST',
      body,
      duplex: 'half',
      headers: {
        'content-length': '1',
        'x-observability-signature': `sha256=${'0'.repeat(64)}`,
      },
    }),
    { INGEST_HMAC_SECRET: 'ingest-only-secret' }
  );

  assert.equal(response.status, 413);
  assert.equal(canceled, true);
  assert.equal(body.locked, false);
});

test('ingest body limits count UTF-8 bytes instead of characters', async () => {
  const request = new Request('https://observability.test/ingest', {
    method: 'POST',
    body: 'ééé',
  });

  assert.equal(await readBoundedRequestText(request, 5), null);
});

test('ingest preserves a valid signed report below the byte limit', async () => {
  const secret = 'ingest-only-secret';
  const body = JSON.stringify({
    platform: 'ios',
    kind: 'crash',
    title: 'EXC_BREAKPOINT',
    release: 'ie.jov.Jovie@1.0+42',
    sampled: false,
  });
  const response = await worker.fetch(
    new Request('https://observability.test/ingest', {
      method: 'POST',
      body,
      headers: {
        'x-observability-signature': await ingestSignature(body, secret),
      },
    }),
    { INGEST_HMAC_SECRET: secret }
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { accepted: true, sampled: false });
});

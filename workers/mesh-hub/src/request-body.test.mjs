import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HubError } from './core.ts';
import { readRequestText } from './request-body.ts';

const isBodyTooLarge = error =>
  error instanceof HubError &&
  error.status === 413 &&
  error.code === 'body_too_large';

test('bounded request reader rejects declared sizes before pulling', async () => {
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
  const request = new Request('https://hub.test/oauth/register', {
    method: 'POST',
    body,
    duplex: 'half',
    headers: { 'content-length': '5' },
  });

  await assert.rejects(() => readRequestText(request, 4), isBodyTooLarge);
  assert.equal(pulled, false);
  assert.equal(body.locked, false);
});

test('bounded request reader cancels false-length streams above the limit', async () => {
  let canceled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(5));
    },
    cancel() {
      canceled = true;
    },
  });
  const request = new Request('https://hub.test/oauth/register', {
    method: 'POST',
    body,
    duplex: 'half',
    headers: { 'content-length': '1' },
  });

  await assert.rejects(() => readRequestText(request, 4), isBodyTooLarge);
  assert.equal(canceled, true);
  assert.equal(body.locked, false);
});

test('bounded request reader counts UTF-8 bytes instead of characters', async () => {
  const request = new Request('https://hub.test/oauth/register', {
    method: 'POST',
    body: 'ééé',
  });

  await assert.rejects(() => readRequestText(request, 5), isBodyTooLarge);
});

test('bounded request reader preserves legitimate text within the limit', async () => {
  const body = 'grant_type=authorization_code&code=valid';
  const request = new Request('https://hub.test/oauth/token', {
    method: 'POST',
    body,
  });

  assert.equal(
    await readRequestText(request, new TextEncoder().encode(body).byteLength),
    body
  );
});

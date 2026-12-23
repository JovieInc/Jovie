import { describe, expect, it } from 'vitest';
import { discardResponseBody } from './discard-response-body';

describe('discardResponseBody', () => {
  it('reads the body to the end so the browser can close the request', async () => {
    const response = new Response('Too Many Requests', { status: 429 });
    await discardResponseBody(response);
    expect(response.bodyUsed).toBe(true);
  });

  it('never rejects when the body was already read or breaks mid-read', async () => {
    const read = new Response('done');
    await read.text();
    await expect(discardResponseBody(read)).resolves.toBeUndefined();

    const broken = new Response(
      new ReadableStream({
        start: controller => controller.error(new Error('aborted')),
      })
    );
    await expect(discardResponseBody(broken)).resolves.toBeUndefined();
  });
});

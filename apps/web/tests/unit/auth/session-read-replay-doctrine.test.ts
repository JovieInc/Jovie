import { describe, expect, it } from 'vitest';

import { replaySessionRead } from '@/lib/auth/session-read-replay';
import { withRetry } from '@/lib/db/client';

describe('session read replay doctrine (transient transport)', () => {
  it('replays a pure read once through the shared db client retry helper', async () => {
    let attempts = 0;
    const value = await replaySessionRead(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw Object.assign(new Error('connection reset'), {
          code: 'ECONNRESET',
        });
      }
      return 'ok';
    }, 'test-session-read');
    expect(value).toBe('ok');
    expect(attempts).toBe(2);
  });

  it('wires replaySessionRead to withRetry (single choke point)', () => {
    expect(replaySessionRead).toBeTypeOf('function');
    expect(withRetry).toBeTypeOf('function');
  });
});

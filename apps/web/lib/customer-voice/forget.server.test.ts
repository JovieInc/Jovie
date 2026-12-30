import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());
const alert = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/actions/fleet/summer-transport', () => ({
  postCustomerEventToSummer: post,
}));
vi.mock('@/lib/error-tracking', () => ({ captureCriticalError: alert }));

import { forgetSupportRecords } from './forget.server';

const email = (id: string) => ({ id, source: 'customer_voice_email' });

describe('forgetSupportRecords', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    post.mockResolvedValue({ status: 202 });
  });

  it('asks only for support mail, by id', async () => {
    await forgetSupportRecords([
      email('a'),
      { id: 'b', source: 'dashboard' },
      email('c'),
    ]);
    expect(post).toHaveBeenCalledTimes(1);
    const [path, body] = post.mock.calls[0]!;
    expect(path).toBe('/ovie/v1/customer-voice/forget');
    expect(JSON.parse(body)).toEqual({
      schema: 'jovie.company-record-forget/v1',
      ids: ['a', 'c'],
    });
  });

  it('stays quiet when there is no support mail', async () => {
    await forgetSupportRecords([{ id: 'b', source: 'dashboard' }]);
    expect(post).not.toHaveBeenCalled();
  });

  it('sends large deletions in batches Summer accepts', async () => {
    await forgetSupportRecords(
      Array.from({ length: 205 }, (_, index) => email(String(index)))
    );
    expect(
      post.mock.calls.map(([, body]) => JSON.parse(body).ids.length)
    ).toEqual([100, 100, 5]);
  });

  it('tries twice, then alerts with the ids instead of failing', async () => {
    post.mockResolvedValue({ status: 503 });
    await expect(forgetSupportRecords([email('a')])).resolves.toBeUndefined();
    expect(post).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledWith(
      'Deleted support mail is still in the company brain',
      expect.any(Error),
      { feedbackItemIds: ['a'] }
    );
  });
});

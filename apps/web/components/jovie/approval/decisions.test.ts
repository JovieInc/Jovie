import { afterEach, describe, expect, it, vi } from 'vitest';
import { updateTask } from '@/app/app/(shell)/dashboard/tasks/task-actions';
import { decide, suggestedLinks } from './decisions';

vi.mock('@/app/app/(shell)/dashboard/tasks/task-actions', () => ({
  updateTask: vi.fn(),
}));

const base = { id: 'north/window', name: 'North Window', detail: 'January 15' };
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('composer decisions', () => {
  it.each([
    ['approve', 'done'],
    ['reject', 'cancelled'],
  ] as const)('maps %s to a versioned task update', async (choice, status) => {
    const update = vi.mocked(updateTask);
    update.mockRejectedValueOnce(new Error('changed'));
    await expect(
      decide({ ...base, kind: 'task', version: 7 }, choice, '')
    ).rejects.toThrow('changed');
    expect(update).toHaveBeenCalledWith(base.id, {
      expectedMutationVersion: 7,
      status,
    });
  });
  it('does not consume an unconfirmed decision even on HTTP 200', async () => {
    const post = vi.fn().mockResolvedValue(Response.json({ success: false }));
    vi.stubGlobal('fetch', post);
    await expect(
      decide(
        { ...base, kind: 'social_link', profileId: 'artist' },
        'reject',
        ''
      )
    ).rejects.toThrow();
    expect(post).toHaveBeenCalledWith(
      '/api/suggestions/social-links/north%2Fwindow/reject',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ profileId: 'artist' }),
      })
    );
  });
  it('keeps informational nudges and avatar selections out of the queue', async () => {
    const suggestions = [
      'profile_nudge',
      'profile_ready',
      'avatar',
      'social_link',
    ].map(type => ({
      type,
      id: type,
      title: 'Check link',
      subtitle: 'Artist',
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ success: true, suggestions }))
    );
    const queue = await suggestedLinks('artist', new AbortController().signal);
    expect(queue.map(item => item.kind)).toEqual(['social_link']);
  });
  it('uses the revision of the exact draft the artist confirmed', async () => {
    const post = vi.fn().mockResolvedValue(Response.json({ action: {} }));
    vi.stubGlobal('fetch', post);
    await decide(
      {
        ...base,
        kind: 'draft',
        sms: true,
        revision: 'v2',
        audience: '12 fans',
      },
      'approve',
      ''
    );
    expect(post).toHaveBeenCalledWith(
      '/api/approvals/north%2Fwindow/decision',
      expect.objectContaining({
        body: JSON.stringify({
          decision: 'accept',
          revision: 'v2',
          content: { confirm: 'send' },
        }),
      })
    );
  });
});

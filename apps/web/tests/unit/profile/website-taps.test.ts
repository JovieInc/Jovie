import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/link/[id]/route';
import { GET } from '@/app/go/[id]/route';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  count: vi.fn(),
  bot: vi.fn(),
}));
vi.mock('@/lib/services/link-wrapping', () => ({
  getWrappedLink: mocks.lookup,
  incrementClickCount: mocks.count,
}));
vi.mock('@/lib/utils/bot-detection', () => ({
  detectBot: mocks.bot,
  logBotDetection: vi.fn(),
  getBotSafeHeaders: () => ({}),
}));
vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: (task: () => unknown) => task(),
}));
vi.mock('@/lib/rate-limit', () => ({
  apiLimiter: { limit: async () => ({ success: true }) },
}));
vi.mock('@/lib/db', () => ({
  db: { insert: () => ({ values: vi.fn() }) },
}));
vi.mock('@/lib/utils/url-encryption.server', () => ({
  generateSignedToken: () => 'fixture',
  verifyChallengeToken: () => true,
}));

const id = 'w_abcdefghijklmnop';
const params = Promise.resolve({ id });
const destination = 'https://tickets.example/show';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.count.mockResolvedValue(true);
  mocks.bot.mockReturnValue({ isBot: false, userAgent: 'browser' });
});

describe('website taps', () => {
  it.each([false, true])(
    'records a tap through either route only for a person (bot: %s)',
    async isBot => {
      mocks.bot.mockReturnValue({ isBot, userAgent: 'browser' });
      mocks.lookup.mockResolvedValue({
        id,
        kind: 'normal',
        originalUrl: destination,
      });
      const normal = await GET(
        new NextRequest(`https://page.example/go/${id}`),
        { params }
      );
      expect(normal.headers.get('Location')).toBe(destination);
      expect(mocks.count).toHaveBeenCalledTimes(isBot ? 0 : 1);
      mocks.lookup.mockResolvedValue({
        id,
        kind: 'sensitive',
        originalUrl: destination,
      });
      const sensitive = await POST(
        new NextRequest(`https://page.example/api/link/${id}`, {
          method: 'POST',
          body: JSON.stringify({ challengeToken: 'fixture' }),
        }),
        { params }
      );
      expect(await sensitive.json()).toMatchObject({ url: destination });
      expect(mocks.count).toHaveBeenCalledTimes(isBot ? 0 : 2);
    }
  );

  it('stops both routes without a click when the artist removes the website', async () => {
    mocks.lookup.mockResolvedValue(null);
    const normal = await GET(new NextRequest(`https://page.example/go/${id}`), {
      params,
    });
    const sensitive = await POST(
      new NextRequest(`https://page.example/api/link/${id}`, {
        method: 'POST',
        body: JSON.stringify({ challengeToken: 'fixture' }),
      }),
      { params }
    );
    expect([normal.status, sensitive.status]).toEqual([404, 404]);
    expect(mocks.count).not.toHaveBeenCalled();
  });
});

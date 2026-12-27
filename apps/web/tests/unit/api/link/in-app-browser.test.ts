import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IN_APP_BROWSERS,
  META_CRAWLERS,
} from '../../../fixtures/meta-user-agents';

const mocks = vi.hoisted(() => ({
  getWrappedLink: vi.fn(),
  limit: vi.fn(),
}));

vi.mock('@/lib/next/schedule-after', () => ({ scheduleAfter: vi.fn() }));
vi.mock('@/lib/services/link-wrapping', () => ({
  getWrappedLink: mocks.getWrappedLink,
  incrementClickCount: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  db: { insert: () => ({ values: vi.fn().mockResolvedValue(undefined) }) },
}));
vi.mock('@/lib/rate-limit', () => ({
  apiLimiter: { limit: mocks.limit },
  createRateLimitHeaders: () => ({}),
}));

import { POST } from '@/app/api/link/[id]/route';
import { createChallengeToken } from '@/lib/utils/url-encryption.server';

const DESTINATION = 'https://destination.example/fan-page';

function confirm(userAgent: string, challengeToken?: string) {
  return POST(
    new NextRequest('https://jov.ie/api/link/abc123', {
      method: 'POST',
      headers: { 'user-agent': userAgent },
      body: JSON.stringify({ challengeToken }),
    }),
    { params: Promise.resolve({ id: 'abc123' }) }
  );
}

describe('confirming a sensitive link', () => {
  beforeEach(() => {
    mocks.limit.mockResolvedValue({ success: true });
    mocks.getWrappedLink.mockReset().mockResolvedValue({
      id: 'link-id',
      originalUrl: DESTINATION,
    });
  });

  it.each(IN_APP_BROWSERS)('gives %s the address', async (_, userAgent) => {
    const response = await confirm(
      userAgent,
      createChallengeToken('abc123').token
    );

    expect(response.status).toBe(200);
    expect((await response.json()).url).toBe(DESTINATION);
  });

  it.each(META_CRAWLERS)(
    'refuses %s even with a valid token',
    async (_, userAgent) => {
      const response = await confirm(
        userAgent,
        createChallengeToken('abc123').token
      );

      expect(response.status).toBe(204);
      expect(mocks.getWrappedLink).not.toHaveBeenCalled();
    }
  );

  it.each(IN_APP_BROWSERS)(
    'needs more than the user agent of %s',
    async (_, userAgent) => {
      const otherLink = createChallengeToken('other').token;

      expect((await confirm(userAgent)).status).toBe(400);
      expect((await confirm(userAgent, otherLink)).status).toBe(403);
      mocks.limit.mockResolvedValue({ success: false });
      expect(
        (await confirm(userAgent, createChallengeToken('abc123').token)).status
      ).toBe(429);
      expect(mocks.getWrappedLink).not.toHaveBeenCalled();
    }
  );
});

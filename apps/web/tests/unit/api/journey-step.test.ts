import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ENUM_PROPERTY_VALUES } from '@/lib/server-analytics-allowlist';

const hoisted = vi.hoisted(() => ({
  record: vi.fn(),
  limit: vi.fn(),
  detectBot: vi.fn(),
  auth: vi.fn(),
  fanState: vi.fn(),
  recordFan: vi.fn(),
}));

vi.mock('@/lib/analytics/returning-fan.server', () => ({
  getReturningFanState: hoisted.fanState,
  recordReturningFan: hoisted.recordFan,
}));
vi.mock('@/lib/auth/cached', () => ({ getOptionalAuth: hoisted.auth }));

vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: hoisted.record,
}));
vi.mock('@/lib/rate-limit', () => ({
  getClientIP: () => '203.0.113.7',
  trackingIpVisitsLimiter: { limit: hoisted.limit },
}));
vi.mock('@/lib/utils/bot-detection', () => ({
  detectBot: hoisted.detectBot,
}));

const { POST } = await import('@/app/api/journey/step/route');

const post = (body: unknown) =>
  POST(
    new NextRequest('https://jov.ie/api/journey/step', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );

describe('POST /api/journey/step', () => {
  it('shares the four additions and rejects unknown names in the storage allowlist', () => {
    for (const step of [
      'address_shown',
      'save_shown',
      'page_shown',
      'show_asked',
    ])
      expect(ENUM_PROPERTY_VALUES.step.has(step)).toBe(true);
    expect(ENUM_PROPERTY_VALUES.step.has('unknown_screen')).toBe(false);
  });
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.detectBot.mockReturnValue({ isBot: false });
    hoisted.limit.mockResolvedValue({ success: true });
    hoisted.record.mockResolvedValue(undefined);
    hoisted.auth.mockResolvedValue({ userId: null });
    hoisted.fanState.mockResolvedValue('counting');
  });

  it.each(['address_shown', 'save_shown', 'page_shown', 'show_asked'])(
    'accepts %s',
    async step => {
      await post({ funnel: 'artist_signup', step });
      expect(hoisted.record).toHaveBeenCalledWith(
        expect.objectContaining({ step })
      );
    }
  );

  it('records a valid client step', async () => {
    const response = await post({
      funnel: 'artist_signup',
      step: 'cta_click',
      surface: 'homepage',
    });
    expect(response.status).toBe(204);
    expect(hoisted.record).toHaveBeenCalledWith({
      funnel: 'artist_signup',
      step: 'cta_click',
      outcome: undefined,
      surface: 'homepage',
      reason: undefined,
    });
    expect(hoisted.limit).toHaveBeenCalledWith('journey:203.0.113.7');
  });

  it.each([
    ['unknown funnel', { funnel: 'lyb', step: 'cta_click' }],
    [
      'server-owned surface',
      {
        funnel: 'artist_signup',
        step: 'cta_click',
        surface: 'server',
      },
    ],
    [
      'extra identifying fields',
      {
        funnel: 'fan_subscribe',
        step: 'cta_click',
        email: 'fan@example.com',
      },
    ],
    ['non-JSON body', 'not json'],
  ])('rejects %s with 400 and records nothing', async (_label, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(hoisted.record).not.toHaveBeenCalled();
  });

  it('acknowledges and drops bot traffic', async () => {
    hoisted.detectBot.mockReturnValue({ isBot: true });
    const response = await post({ funnel: 'fan_subscribe', step: 'cta_click' });
    expect(response.status).toBe(204);
    expect(hoisted.limit).not.toHaveBeenCalled();
    expect(hoisted.record).not.toHaveBeenCalled();
  });

  it('acknowledges and drops rate-limited or degraded traffic', async () => {
    hoisted.limit.mockResolvedValueOnce({ success: false });
    hoisted.limit.mockResolvedValueOnce({ success: true, degraded: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await post({
        funnel: 'fan_subscribe',
        step: 'cta_click',
      });
      expect(response.status).toBe(204);
    }
    expect(hoisted.record).not.toHaveBeenCalled();
  });

  describe('a returning fan shown the song page', () => {
    const visit = '3f0c6e7a-5b1d-4c2e-9a8b-0d1e2f3a4b5c';

    it('counts the visit and never mixes it into the sign-up funnel', async () => {
      const response = await post({ returningFan: 'seen', visit });
      expect(response.status).toBe(204);
      expect(hoisted.recordFan).toHaveBeenCalledExactlyOnceWith('seen', visit);
      expect(hoisted.record).not.toHaveBeenCalled();
    });

    it.each([
      ['a machine', () => hoisted.detectBot.mockReturnValue({ isBot: true })],
      [
        'a signed-in artist or teammate',
        () => hoisted.auth.mockResolvedValue({ userId: 'user-1' }),
      ],
      ['a decided test', () => hoisted.fanState.mockResolvedValue('kept')],
    ])('leaves out %s', async (_case, arrange) => {
      arrange();
      const response = await post({ returningFan: 'seen', visit });
      expect(response.status).toBe(204);
      expect(hoisted.recordFan).not.toHaveBeenCalled();
    });

    it.each([
      { returningFan: 'seen', visit: 'nora' },
      { returningFan: 'bought', visit },
      { returningFan: 'seen', visit, email: 'fan@example.com' },
    ])('refuses anything but a step and a visit id: %o', async body => {
      expect((await post(body)).status).toBe(400);
      expect(hoisted.recordFan).not.toHaveBeenCalled();
    });
  });
});

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  incrementProfileViews: vi.fn(),
  recordFunnelStep: vi.fn(),
  limit: vi.fn(),
}));

vi.mock('@sentry/nextjs', () => ({ addBreadcrumb: vi.fn() }));
vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: hoisted.recordFunnelStep,
}));
vi.mock('@/lib/analytics/self-exclusion', () => ({
  shouldExcludeSelfByHandle: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/services/profile', () => ({
  incrementProfileViews: hoisted.incrementProfileViews,
}));
vi.mock('@/lib/rate-limit', () => ({
  createRateLimitHeaders: () => ({}),
  getClientIP: () => '203.0.113.7',
  publicProfileLimiter: { limit: hoisted.limit },
  trackingIpVisitsLimiter: { limit: hoisted.limit },
}));

const profileView = await import('@/app/api/profile/view/route');
const journeyStep = await import('@/app/api/journey/step/route');

const DESKTOP_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const LIGHTHOUSE_PHONE =
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';

const PEOPLE: readonly (readonly [string, string])[] = [
  [
    'iPhone Safari',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ],
  [
    'Android Chrome',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  ],
  [
    'a Cubot Android phone',
    'Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  ],
  ['desktop Chrome', DESKTOP_CHROME],
  [
    'Instagram on iPhone',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 360.0.0.30.85 (iPhone15,2; iOS 18_1; en_US; en; scale=3.00; 1179x2556; 675000000)',
  ],
  [
    'Instagram on Android',
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 360.0.0.52.192 Android (34/14; 480dpi; 1080x2115; samsung; SM-S918B; dm3q; qcom; en_US; 670000000)',
  ],
  [
    'TikTok on iPhone',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.4.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US BytedanceWebview/d8a21c6',
  ],
  [
    'TikTok on Android',
    'Mozilla/5.0 (Linux; Android 14; SM-S918B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 trill_370402 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/musical_ly app_version/37.4.2 ByteLocale/en Region/US BytedanceWebview/d8a21c6',
  ],
];

const AUTOMATED: readonly (readonly [string, Record<string, string>])[] = [
  [
    'Cloud Desktop Chrome',
    {
      'x-vercel-forwarded-for': '20.42.1.25',
      'user-agent': DESKTOP_CHROME.replace('143.0.0.0', '148.0.7778.96'),
    },
  ],
  [
    'Cloud Lighthouse',
    { 'x-real-ip': '3.5.140.12', 'user-agent': LIGHTHOUSE_PHONE },
  ],
  ['Agent', { 'user-agent': 'Claude-Agent/1.0' }],
  ['Opt-out', { 'user-agent': DESKTOP_CHROME, cookie: 'jovie_synthetic=1' }],
  [
    'headless Chrome',
    {
      'user-agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36',
    },
  ],
  [
    'a Playwright desktop run',
    { 'user-agent': DESKTOP_CHROME, 'x-synthetic-monitoring': 'playwright' },
  ],
  [
    'a Lighthouse phone run',
    { 'user-agent': LIGHTHOUSE_PHONE, 'x-synthetic-monitoring': 'lighthouse' },
  ],
  [
    'the synthetic monitor',
    { 'user-agent': 'Jovie-SyntheticMonitoring/1.0 (Playwright)' },
  ],
  ['Puppeteer', { 'user-agent': `${DESKTOP_CHROME} Puppeteer/24.0` }],
  [
    'an uptime check',
    { 'user-agent': 'Mozilla/5.0+(compatible; UptimeRobot/2.0)' },
  ],
  [
    'a crawler outside the known list',
    { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.2)' },
  ],
  ['the Instagram link preview', { 'user-agent': 'Instagram 123.0' }],
  ['the Facebook link preview', { 'user-agent': 'facebookexternalhit/1.1' }],
];

const send = async (headers: Record<string, string>, host = 'jov.ie') => {
  const post = (path: string, body: object) =>
    new NextRequest(`https://${host}${path}`, {
      method: 'POST',
      headers: { ...headers, host },
      body: JSON.stringify(body),
    });
  const view = await profileView.POST(
    post('/api/profile/view', { handle: 'dualipa' })
  );
  const step = await journeyStep.POST(
    post('/api/journey/step', { funnel: 'artist_signup', step: 'cta_click' })
  );
  return { view: view.status, step: step.status };
};

const expectCounted = () => {
  expect(hoisted.incrementProfileViews).toHaveBeenCalledWith('dualipa');
  expect(hoisted.recordFunnelStep).toHaveBeenCalledWith(
    expect.objectContaining({ funnel: 'fan_subscribe', step: 'profile_view' })
  );
  expect(hoisted.recordFunnelStep).toHaveBeenCalledWith(
    expect.objectContaining({ funnel: 'artist_signup', step: 'cta_click' })
  );
};

const expectNothingCounted = () => {
  expect(hoisted.incrementProfileViews).not.toHaveBeenCalled();
  expect(hoisted.recordFunnelStep).not.toHaveBeenCalled();
};

describe('who counts as a fan (JOV-16049)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VERCEL', '1');
    hoisted.limit.mockResolvedValue({ success: true });
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(['20.42.1.25', '3.5.140.12', '192.0.2.8'])(
    'counts an ordinary browser even in a data-center city (%s)',
    async ip => {
      await send({
        'x-real-ip': ip,
        'x-vercel-ip-city': 'Ashburn',
        'user-agent': DESKTOP_CHROME,
      });
      expectCounted();
    }
  );
  it.each(PEOPLE)('counts %s', async (_label, userAgent) => {
    await send({ 'user-agent': userAgent });
    expectCounted();
  });

  it.each(AUTOMATED)(
    'leaves out %s without an error',
    async (_label, headers) => {
      expect(await send(headers)).toEqual({ view: 200, step: 204 });
      expectNothingCounted();
    }
  );

  it.each(['staging.jov.ie', 'jovie-abc123-jovie.vercel.app'])(
    'leaves out a real browser on %s without an error',
    async host => {
      expect(await send({ 'user-agent': DESKTOP_CHROME }, host)).toEqual({
        view: 200,
        step: 204,
      });
      expectNothingCounted();
    }
  );
});

it('sets a host-only session cookie that excludes subsequent agent visits', async () => {
  const { GET } = await import('@/app/api/synthetic/opt-out/route');
  const response = await GET(
    new NextRequest('https://jov.ie/api/synthetic/opt-out')
  );
  expect(response.headers.get('cache-control')).toContain('no-store');
  const cookie = response.headers.get('set-cookie') ?? '';
  expect(cookie).toMatch(
    /jovie_synthetic=1; Path=\/; Secure; HttpOnly; SameSite=lax/i
  );
  expect(cookie).not.toMatch(/Domain=|Expires=|Max-Age=/i);
  vi.clearAllMocks();
  await send({ 'user-agent': DESKTOP_CHROME, cookie: cookie.split(';')[0] });
  expectNothingCounted();
});

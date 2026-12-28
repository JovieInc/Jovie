import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getFlags } from '@/app/api/extension/flags/route';
import { GET as getSummary } from '@/app/api/extension/summary/route';

const { auth, summary } = vi.hoisted(() => ({
  auth: vi.fn(),
  summary: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({ getOptionalAuth: auth }));
vi.mock('@/lib/extensions/summary', () => ({ buildExtensionSummary: summary }));

const flagsRequest = () =>
  new Request('https://example.com/api/extension/flags');
const summaryRequest = (pageUrl?: string) => {
  const tab = new URL('https://workstation.awal.com/new?session=private#draft');
  tab.username = 'fixture-user';
  tab.password = 'fixture-password';
  const params = new URLSearchParams({
    url: pageUrl ?? tab.href,
    title: 'Release',
    subject: 'other-user',
  });
  return new Request(`https://example.com/api/extension/summary?${params}`);
};

describe('extension API account binding', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('publishes the current session subject on a non-cacheable flags response', async () => {
    auth.mockResolvedValueOnce({ userId: 'session-account' });
    const response = await getFlags(flagsRequest());
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toMatchObject({
      signedIn: true,
      subject: 'session-account',
    });
  });

  it('keeps flags anonymous and does not build a summary when signed out', async () => {
    auth.mockResolvedValue({ userId: null });
    const flags = await getFlags(flagsRequest());
    expect(await flags.json()).toMatchObject({
      signedIn: false,
      subject: null,
    });
    const response = await getSummary(summaryRequest());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(summary).not.toHaveBeenCalled();
  });

  it('uses the authenticated subject when building an extension summary', async () => {
    auth.mockResolvedValueOnce({ userId: 'session-account' });
    summary.mockResolvedValueOnce({ subject: 'session-account' });
    const response = await getSummary(summaryRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ subject: 'session-account' });
    expect(summary).toHaveBeenCalledWith({
      subject: 'session-account',
      pageUrl: new URL('https://workstation.awal.com/new'),
      pageTitle: 'Release',
    });
    expect(summary.mock.calls[0]?.[0]?.pageUrl.href).toBe(
      'https://workstation.awal.com/new'
    );
  });

  it.each(['javascript:alert(1)', 'chrome://settings', 'https://'])(
    'rejects an invalid tab URL (%s) before building a summary',
    async pageUrl => {
      const response = await getSummary(summaryRequest(pageUrl));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Invalid page URL' });
      expect(summary).not.toHaveBeenCalled();
    }
  );

  it('keeps the missing URL validation distinct from malformed URLs', async () => {
    const response = await getSummary(summaryRequest(''));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Missing page URL' });
    expect(summary).not.toHaveBeenCalled();
  });

  it('returns a non-cacheable JSON error when flags cannot resolve auth', async () => {
    auth.mockRejectedValueOnce(new Error('internal detail'));
    const response = await getFlags(flagsRequest());
    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Origin');
    expect(await response.json()).toEqual({
      error: 'Unable to load extension flags.',
    });
  });
});

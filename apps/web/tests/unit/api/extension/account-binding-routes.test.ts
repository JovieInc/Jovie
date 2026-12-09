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
const summaryRequest = () =>
  new Request(
    'https://example.com/api/extension/summary?url=https%3A%2F%2Fdistrokid.com&title=Release&subject=other-user'
  );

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
      pageUrl: 'https://distrokid.com',
      pageTitle: 'Release',
    });
  });
});

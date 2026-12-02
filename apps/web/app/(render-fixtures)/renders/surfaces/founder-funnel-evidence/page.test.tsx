import { describe, expect, it, vi } from 'vitest';
import FounderFunnelEvidencePage from './page';

const allow = vi.hoisted(() => vi.fn());
vi.mock('@/lib/render-fixture-policy', () => ({
  isRenderFixtureEnabled: allow,
  RENDER_FIXTURE_METADATA: { robots: { index: false, follow: false } },
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('fixture not found');
  },
}));

describe('the private founder funnel evidence route', () => {
  it('rejects requests outside the existing fixture authorization', async () => {
    allow.mockReturnValueOnce(false);
    await expect(
      FounderFunnelEvidencePage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow('fixture not found');
  });

  it('passes the named unknown state to the actual fixture with signed-out defaults', async () => {
    allow.mockReturnValueOnce(true);
    const fixture = await FounderFunnelEvidencePage({
      searchParams: Promise.resolve({ capture: 'unknown' }),
    });
    expect(fixture).toMatchObject({
      props: {
        forceSignedOutDefaults: true,
        children: { props: { captureState: 'unknown' } },
      },
    });
  });
  it('rejects any capture state other than the two fixed fixtures', async () => {
    allow.mockReturnValueOnce(true);
    await expect(
      FounderFunnelEvidencePage({
        searchParams: Promise.resolve({ capture: 'customer' }),
      })
    ).rejects.toThrow('fixture not found');
  });
});

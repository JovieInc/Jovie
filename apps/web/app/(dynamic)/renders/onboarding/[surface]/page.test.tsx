import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OnboardingRenderPage, {
  dynamicParams,
  generateStaticParams,
} from './page';

const guard = vi.hoisted(() => ({ enabled: true }));
vi.mock('@/lib/render-fixture-policy', () => ({
  isRenderFixtureEnabled: () => guard.enabled,
  RENDER_FIXTURE_METADATA: { robots: { index: false, follow: false } },
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/components/providers/ClientProviders', () => ({
  ClientProviders: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/lib/screen-cert/OnboardingRenderFixture', () => ({
  OnboardingRenderFixture: ({ surfaceId }: { surfaceId: string }) => (
    <div data-testid={surfaceId} />
  ),
}));

describe('isolated onboarding render admission', () => {
  beforeEach(() => {
    guard.enabled = true;
  });
  it('prerenders only the bounded fixture states and denies runtime fallback', () => {
    expect(dynamicParams).toBe(false);
    expect(generateStaticParams()).toEqual([
      { surface: 'picker' },
      { surface: 'recovery' },
      { surface: 'waitlist-reserved' },
      { surface: 'intake-retry' },
      { surface: 'restored' },
      { surface: 'waitlist-artist-search' },
    ]);
  });
  it('rejects the fixture when the existing environment guard denies admission', async () => {
    guard.enabled = false;
    await expect(
      OnboardingRenderPage({ params: Promise.resolve({ surface: 'picker' }) })
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });
  it.each([
    'arbitrary',
    'picker-extra',
    'waitlist',
    'picker/extra',
    'restored-extra',
    'intake-retry-extra',
    'picker-pending',
    'waitlist-pending',
    'waitlist-failed',
    'waitlist-unverified',
  ])('rejects an unknown state %s', async surface => {
    await expect(
      OnboardingRenderPage({ params: Promise.resolve({ surface }) })
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });
  it.each([
    'picker',
    'recovery',
    'waitlist-reserved',
    'intake-retry',
    'restored',
    'waitlist-artist-search',
  ])(
    'keeps the real %s fixture reachable for targeted review',
    async surface => {
      render(
        await OnboardingRenderPage({ params: Promise.resolve({ surface }) })
      );
      expect(screen.getByTestId(`onboarding-${surface}`)).toBeInTheDocument();
    }
  );
});

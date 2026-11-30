import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import HomeSurveyRenderPage, { metadata } from './page';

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
vi.mock('@/lib/screen-cert/AppRenderSurface', () => ({
  AppRenderSurface: ({ surfaceId }: { surfaceId: string }) => (
    <div data-testid={surfaceId} />
  ),
}));

describe('isolated Home survey render admission', () => {
  beforeEach(() => {
    guard.enabled = true;
  });

  it('uses the existing environment guard before rendering the fixture', () => {
    guard.enabled = false;
    expect(() => HomeSurveyRenderPage()).toThrow('NEXT_NOT_FOUND');
  });

  it('renders the registered Home fixture without a public page shell', () => {
    render(<HomeSurveyRenderPage />);
    expect(screen.getByTestId('home-survey')).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HomepageRound2RenderPage, { metadata } from './page';

const connection = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next/server', () => ({ connection }));

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, quality, loading, ...rest } = props;
    void fill;
    void priority;
    void quality;
    void loading;
    return <img alt='' {...rest} />;
  },
}));

describe('Homepage round 2 render fixture route', () => {
  beforeEach(() => {
    connection.mockClear();
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('CI', 'true');
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('renders all five round-2 sections for visual capture', async () => {
    render(await HomepageRound2RenderPage());
    expect(connection).toHaveBeenCalledOnce();

    const stack = screen.getByTestId('homepage-round2-sections');
    const view = within(stack);
    expect(
      view.getByTestId('homepage-round2-section-every-release')
    ).toBeVisible();
    expect(
      view.getByTestId('homepage-round2-section-every-asset')
    ).toBeVisible();
    expect(view.getByTestId('homepage-round2-section-ask-jovie')).toBeVisible();
    expect(
      view.getByTestId('homepage-round2-section-your-profile')
    ).toBeVisible();
    expect(view.getByTestId('homepage-round2-section-claim')).toBeVisible();
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });

  it('rejects production even when the managed fixture mode is set', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    await expect(HomepageRound2RenderPage()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

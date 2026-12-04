import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import FounderFunnelRenderPage, { metadata } from './page';

const connection = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/renders/surfaces/founder-funnel',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next/server', () => ({ connection }));
vi.mock('@/components/providers/NuqsProvider', async () => {
  const { NuqsAdapter } = await import('nuqs/adapters/react');
  return { NuqsProvider: NuqsAdapter };
});

describe('Founder Funnel render fixture route', () => {
  beforeEach(() => {
    connection.mockClear();
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('CI', 'true');
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
    vi.stubGlobal(
      'requestIdleCallback',
      vi.fn(() => 1)
    );
    vi.stubGlobal('cancelIdleCallback', vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('renders the actual funnel and its synthetic drill-down without requesting admin data', async () => {
    const fetch = vi.fn(
      async (_input: RequestInfo | URL) => new Response('{}')
    );
    vi.stubGlobal('fetch', fetch);

    render(
      await FounderFunnelRenderPage({ searchParams: Promise.resolve({}) })
    );
    expect(connection).toHaveBeenCalledOnce();

    const funnel = await screen.findByTestId('founder-funnel-render-fixture');
    const view = within(funnel);
    expect(
      view.getByRole('heading', { name: 'Customer Funnel' })
    ).toBeVisible();
    const accounts = view.getByRole('link', { name: /^Accounts created\b/ });
    expect(accounts).toHaveAttribute(
      'href',
      `${APP_ROUTES.ADMIN_GROWTH}?funnelStage=accounts_created&funnelRange=30d`
    );
    expect(within(accounts).getByText('42', { exact: true })).toBeVisible();
    expect(accounts).toHaveAccessibleDescription(
      'Accounts created during the fixture window. Inspect underlying entities.'
    );
    expect(
      fetch.mock.calls.some(([input]) =>
        String(input).includes('/api/admin/hud/founder-funnel')
      )
    ).toBe(false);
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });

  it('renders both real Ovie discussion links over seeded data in the requested state', async () => {
    const fetch = vi.fn(
      async (_input: RequestInfo | URL) => new Response('{}')
    );
    vi.stubGlobal('fetch', fetch);

    render(
      await FounderFunnelRenderPage({
        searchParams: Promise.resolve({ capture: 'ovie-discussion' }),
      })
    );
    const fixture = await screen.findByTestId('ovie-discussion-render-fixture');
    for (const surface of ['ovie-composer-dock', 'ovie-inbox']) {
      const parent = within(fixture).getByTestId(surface);
      expect(
        within(parent).getByRole('link', { name: 'Discuss' })
      ).toHaveAttribute(
        'href',
        '/app/ov/chat?discuss=summer%3Acapture-decision'
      );
    }
    expect(
      fetch.mock.calls.some(([input]) =>
        String(input).includes('/api/ovie/inbox')
      )
    ).toBe(false);
  });

  it('rejects production even when the managed fixture mode is set', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    for (const capture of [undefined, 'ovie-discussion']) {
      await expect(
        FounderFunnelRenderPage({
          searchParams: Promise.resolve({ capture }),
        })
      ).rejects.toThrow('NEXT_NOT_FOUND');
    }
  });

  it('rejects requests without either fixture flag', async () => {
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', undefined);
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', undefined);
    await expect(
      FounderFunnelRenderPage({
        searchParams: Promise.resolve({ capture: 'ovie-discussion' }),
      })
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { providersMock, getSessionUserSeedMock } = vi.hoisted(() => ({
  providersMock: vi.fn(),
  getSessionUserSeedMock: vi.fn(async () => null as { id: string } | null),
}));

vi.mock('@/lib/auth/cached', () => ({
  getSessionUserSeed: getSessionUserSeedMock,
}));

vi.mock('@/components/providers/ResolvedClientProviders', () => ({
  ResolvedClientProviders: (props: { readonly children: ReactNode }) => {
    providersMock(props);
    return <div data-testid='resolved-client-providers'>{props.children}</div>;
  },
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('app route layout', () => {
  it('only renders the route client providers', async () => {
    const { default: AppLayout } = await import('./layout');

    render(
      await AppLayout({
        children: <div data-testid='app-child'>workspace</div>,
      })
    );

    const provider = screen.getByTestId('resolved-client-providers');
    expect(provider).toBeInTheDocument();
    expect(screen.getByTestId('app-child')).toBeInTheDocument();
  });

  it.each([
    ['the signed-in user', { id: 'ba_a' }, 'ba_a'],
    ['nobody when signed out', null, null],
  ])('streams the id of %s to the providers', async (_case, user, id) => {
    getSessionUserSeedMock.mockResolvedValueOnce(user);
    const { default: AppLayout } = await import('./layout');

    render(await AppLayout({ children: <div>workspace</div> }));

    await expect(providersMock.mock.lastCall?.[0].serverUserId).resolves.toBe(
      id
    );
  });
});

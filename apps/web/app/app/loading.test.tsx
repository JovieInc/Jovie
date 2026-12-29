import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { headersMock, cookiesMock } = vi.hoisted(() => ({
  headersMock: vi.fn(),
  cookiesMock: vi.fn(),
}));

vi.mock('next/headers', () => ({ headers: headersMock, cookies: cookiesMock }));

vi.mock('@/components/organisms/AppShellSkeleton', () => ({
  AppShellSkeleton: ({
    brandVariant,
    sidebarCollapsed,
    main,
  }: {
    readonly brandVariant?: 'jovie' | 'ov';
    readonly sidebarCollapsed?: boolean;
    readonly main?: React.ReactNode;
  }) => (
    <div
      data-testid='app-shell-skeleton'
      data-sidebar-collapsed={sidebarCollapsed}
      data-brand-variant={brandVariant ?? 'jovie'}
    >
      {main}
    </div>
  ),
}));
// Both cold-boot boundaries call renderShellBootSkeleton from the same module.
vi.mock('./(shell)/shell-route-skeleton', () => {
  const resolveShellRouteSkeleton = (pathname: string | null) => (
    <div data-testid={`route-skeleton:${pathname}`} />
  );
  return {
    resolveShellRouteSkeleton,
    renderShellBootSkeleton: ({
      pathname,
      sidebarStateCookie,
      brandVariant,
    }: {
      readonly pathname: string | null;
      readonly sidebarStateCookie: string | undefined;
      readonly brandVariant: 'jovie' | 'ov';
    }) => (
      <div
        data-testid='app-shell-skeleton'
        data-sidebar-collapsed={sidebarStateCookie === 'false'}
        data-brand-variant={brandVariant ?? 'jovie'}
      >
        {resolveShellRouteSkeleton(pathname)}
      </div>
    ),
  };
});

import AppLoading from './loading';

describe('app/app/loading.tsx', () => {
  beforeEach(() => {
    cookiesMock.mockResolvedValue({ get: () => undefined });
    headersMock.mockReset();
    headersMock.mockResolvedValue(
      new Headers({ 'x-jovie-app-shell-mode': 'customer' })
    );
  });

  it('renders the canonical shell skeleton without a rollout lookup', async () => {
    const ui = await AppLoading();
    const { getByTestId } = render(ui);

    expect(getByTestId('app-shell-skeleton')).toBeInTheDocument();
  });

  it.each(['customer', 'ov'])(
    'preserves the collapsed cookie in the %s workspace',
    async mode => {
      headersMock.mockResolvedValue(
        new Headers({ 'x-jovie-app-shell-mode': mode })
      );
      cookiesMock.mockResolvedValue({ get: () => ({ value: 'false' }) });
      const { getByTestId } = render(await AppLoading());
      expect(getByTestId('app-shell-skeleton')).toHaveAttribute(
        'data-sidebar-collapsed',
        'true'
      );
    }
  );

  it.each([undefined, 'true', 'invalid'])(
    'keeps the sidebar expanded for cookie %s',
    async value => {
      cookiesMock.mockResolvedValue({
        get: () => (value === undefined ? undefined : { value }),
      });
      const { getByTestId } = render(await AppLoading());
      expect(getByTestId('app-shell-skeleton')).toHaveAttribute(
        'data-sidebar-collapsed',
        'false'
      );
    }
  );

  it('uses the OV skin for the cold operator loading boundary', async () => {
    headersMock.mockResolvedValue(
      new Headers({ 'x-jovie-app-shell-mode': 'ov' })
    );
    const { getByTestId } = render(await AppLoading());

    expect(
      getByTestId('app-shell-skeleton').getAttribute('data-brand-variant')
    ).toBe('ov');
  });

  it('keeps customer loading routes on the Jovie skin', async () => {
    const { getByTestId } = render(await AppLoading());

    expect(
      getByTestId('app-shell-skeleton').getAttribute('data-brand-variant')
    ).toBe('jovie');
  });

  it.each(['/app/tasks', '/app/chat', '/app'])(
    'uses the shell route skeleton for %s, matching the shell fallback',
    async nextUrl => {
      headersMock.mockResolvedValue(
        new Headers({
          'x-jovie-app-shell-mode': 'customer',
          'next-url': nextUrl,
        })
      );

      const { getByTestId } = render(await AppLoading());

      expect(getByTestId('app-shell-skeleton')).toContainElement(
        getByTestId(`route-skeleton:${nextUrl}`)
      );
    }
  );
});

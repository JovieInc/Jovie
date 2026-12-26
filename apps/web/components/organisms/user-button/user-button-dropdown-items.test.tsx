import { Button, CommonDropdown } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { getPermittedAppShellWorkspaces } from '@/lib/app-shell/workspaces';
import { queryKeys } from '@/lib/queries/keys';
import type { ChatUsageData } from '@/lib/queries/useChatUsageQuery';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { avatarBindings } from '@/tests/utils/avatar-bindings';
import {
  type BuildDropdownItemsParams,
  buildDropdownItems,
} from './user-button-dropdown-items';

const usageFixture: ChatUsageData = {
  plan: 'pro',
  weeklyLimit: 70,
  used: 5,
  remaining: 65,
  resetAt: '2026-08-24T18:00:00.000Z',
  isExhausted: false,
  warningThreshold: 14,
  isNearLimit: false,
};

function renderMenu(params: Partial<BuildDropdownItemsParams> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(queryKeys.chat.usage(), usageFixture);

  const handleSettings = vi.fn();
  const items = buildDropdownItems({
    billingStatus: { loading: false, isPro: true },
    loading: { manageBilling: false, upgrade: false, signOut: false },
    userImageUrl: undefined,
    displayName: 'Test User',
    userInitials: 'TU',
    formattedUsername: '@test',
    contactEmail: 'test@example.com',
    handleProfile: vi.fn(),
    handleHelp: vi.fn(),
    handleSettings,
    iosAlphaAccess: { hasAccess: false, installUrl: null },
    usageStatsUrl: APP_ROUTES.SETTINGS_USAGE,
    handleManageBilling: vi.fn(),
    handleUpgrade: vi.fn(),
    upgradeLabel: 'Upgrade',
    handleSignOut: vi.fn(),
    setIsFeedbackOpen: vi.fn(),
    isElectronRuntime: false,
    moneyHidden: false,
    showWorkspaceLock: false,
    permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: true }),
    pathname: APP_ROUTES.DASHBOARD,
    ...params,
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <CommonDropdown
        items={items}
        open
        onOpenChange={() => undefined}
        trigger={<Button type='button'>Open menu</Button>}
        contentClassName='w-80'
        maxHeight={480}
      />
    </QueryClientProvider>
  );

  return { ...view, handleSettings };
}

describe('buildDropdownItems menu', () => {
  it('names the profile action with the visible account text', () => {
    renderMenu();
    expect(
      screen.getByRole('menuitem', {
        name: 'Open profile for TU Test User Pro @test',
      })
    ).toHaveTextContent('TU Test User Pro @test');
  });

  it('invokes settings when the Settings row is activated', async () => {
    const user = userEvent.setup();
    const { handleSettings, container } = renderMenu();

    await user.click(screen.getByRole('menuitem', { name: /settings/i }));
    expect(handleSettings).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('lists Switch Workspace for admins', async () => {
    const { container } = renderMenu();
    expect(
      screen.getByRole('menuitem', { name: /switch workspace/i })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('omits Switch Workspace for single-workspace viewers', async () => {
    const { container } = renderMenu({
      permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: false }),
    });
    expect(
      screen.queryByRole('menuitem', { name: /switch workspace/i })
    ).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('keeps the build/version line decorative so it is not a bare menu child', async () => {
    renderMenu();
    const diagnostic = document.querySelector(
      '[data-testid="app-build-diagnostics"]'
    );
    expect(diagnostic).not.toBeNull();
    // A menu may only own menuitems and separators; the version stamp is
    // metadata, so it is hidden from assistive technology instead of
    // counted as a menu child.
    expect(diagnostic).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('[role="menu"]')?.textContent).toContain(
      'Version'
    );
  });
});

it('forwards the stable person identity to avatar fallbacks', () => {
  expect(
    avatarBindings(
      'components/organisms/user-button/user-button-dropdown-items.tsx'
    )
  ).toEqual(['seed']);
});

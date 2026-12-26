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

function renderMenu(
  params: Partial<BuildDropdownItemsParams> = {},
  usage = usageFixture
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(queryKeys.chat.usage(), usage);

  const handleSettings = vi.fn();
  const items = buildDropdownItems({
    billingStatus: { loading: false, isPro: true },
    loading: { manageBilling: false, upgrade: false, signOut: false },
    userImageUrl: undefined,
    displayName: 'Test User',
    userInitials: 'TU',
    formattedUsername: '@test',
    handleProfile: vi.fn(),
    handleHelp: vi.fn(),
    handleSettings,
    iosAlphaAccess: { hasAccess: false, installUrl: null },
    handleManageBilling: vi.fn(),
    handleUpgrade: vi.fn(),
    handleSignOut: vi.fn(),
    setIsFeedbackOpen: vi.fn(),
    isElectronRuntime: false,
    moneyHidden: false,
    permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: true }),
    pathname: APP_ROUTES.DASHBOARD,
    ...params,
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <CommonDropdown
        items={items}
        preserveHierarchy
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
        name: 'Open profile for TU Test User @test · Jovie Pro',
      })
    ).toHaveTextContent(/Test User\s*@test · Jovie Pro/);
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

  it('shows an active trial even when billing reports the free entitlement', () => {
    renderMenu({
      billingStatus: {
        loading: false,
        isPro: false,
        plan: 'free',
        trialEndsAt: '2099-01-01T00:00:00Z',
      },
    });
    expect(screen.getByText('@test · Jovie Pro Trial')).toBeVisible();
  });
  for (const plan of ['free', 'trial', 'pro', 'max']) {
    it.each([false, true])(
      `keeps Sign out last on ${plan} with admin=%s`,
      isAdmin => {
        renderMenu({
          billingStatus: {
            loading: false,
            isPro: plan === 'pro' || plan === 'max',
            plan,
          },
          permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin }),
        });
        const rows = screen.getAllByRole('menuitem');
        expect(rows.at(-1)).toHaveAccessibleName(/^Sign out/);
        expect(rows[2]).toHaveAccessibleName(
          plan === 'pro' || plan === 'max' ? 'Billing' : 'Upgrade'
        );
        expect(Boolean(screen.queryByText('Switch workspace'))).toBe(isAdmin);
      }
    );
  }
  it.each([79, 80, 81, 100])(
    'warns only above the threshold at %i percent',
    used => {
      renderMenu(
        {},
        { ...usageFixture, weeklyLimit: 100, used, remaining: 100 - used }
      );
      expect(Boolean(screen.queryByText(/Usage remaining/))).toBe(used > 80);
    }
  );
  it('opens Help and legal links from the keyboard', async () => {
    const user = userEvent.setup();
    renderMenu({
      handleOpenShortcuts: vi.fn(),
      iosAlphaAccess: { hasAccess: true, installUrl: null },
    });
    const help = screen.getByRole('menuitem', { name: 'Help' });
    help.focus();
    await user.keyboard('{ArrowRight}');
    expect(await screen.findByText('Help center')).toBeVisible();
    for (const label of [
      'Keyboard shortcuts',
      'Get the Mac app',
      'Install iOS alpha',
      'Send feedback',
      'Privacy and terms',
    ])
      expect(screen.getByText(label)).toBeVisible();
    await user.keyboard('{End}{ArrowRight}');
    expect(await screen.findByText('Privacy Policy')).toBeVisible();
    expect(screen.getByText('Terms of Service')).toBeVisible();
    expect(screen.getByText('Cookie Policy')).toBeVisible();
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(help).toHaveFocus();
  });
});

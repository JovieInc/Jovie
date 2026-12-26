import { Button, CommonDropdown } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fn } from 'storybook/test';
import { APP_ROUTES } from '@/constants/routes';
import {
  APP_SHELL_WORKSPACES,
  getPermittedAppShellWorkspaces,
} from '@/lib/app-shell/workspaces';
import { queryKeys } from '@/lib/queries/keys';
import type { ChatUsageData } from '@/lib/queries/useChatUsageQuery';
import {
  type BuildDropdownItemsParams,
  buildDropdownItems,
} from './user-button-dropdown-items';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: Infinity },
  },
});

const usageFixture: ChatUsageData = {
  plan: 'pro',
  weeklyLimit: 70,
  used: 12,
  remaining: 58,
  resetAt: '2026-08-24T18:00:00.000Z',
  isExhausted: false,
  warningThreshold: 14,
  isNearLimit: false,
};

queryClient.setQueryData(queryKeys.chat.usage(), usageFixture);

function UserButtonDropdownItems(params: Partial<BuildDropdownItemsParams>) {
  const items = buildDropdownItems({
    billingStatus: { loading: false, isPro: true },
    loading: { manageBilling: false, upgrade: false, signOut: false },
    userImageUrl: undefined,
    displayName: 'Tim White',
    userInitials: 'TW',
    formattedUsername: '@timwhite',
    contactEmail: 'tim@jov.ie',
    handleProfile: fn(),
    handleHelp: fn(),
    handleSettings: fn(),
    iosAlphaAccess: { hasAccess: false, installUrl: null },
    usageStatsUrl: APP_ROUTES.SETTINGS_USAGE,
    handleManageBilling: fn(),
    handleUpgrade: fn(),
    upgradeLabel: 'Upgrade',
    handleSignOut: fn(),
    setIsFeedbackOpen: fn(),
    handleOpenShortcuts: fn(),
    isElectronRuntime: false,
    moneyHidden: false,
    showWorkspaceLock: false,
    permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: true }),
    pathname: APP_ROUTES.DASHBOARD,
    ...params,
  });

  return (
    <CommonDropdown
      items={items}
      open
      modal={false}
      onOpenChange={() => undefined}
      trigger={<Button type='button'>Account menu</Button>}
      contentClassName='w-80'
      maxHeight={480}
    />
  );
}

const meta: Meta<typeof UserButtonDropdownItems> = {
  title: 'Organisms/UserButton/DropdownItems',
  component: UserButtonDropdownItems,
  parameters: {
    layout: 'centered',
    backgrounds: { default: 'dark' },
    docs: {
      description: {
        component:
          'Signed-in account dropdown structure, including workspace switch for admins.',
      },
    },
  },
  decorators: [
    Story => (
      <QueryClientProvider client={queryClient}>
        <Story />
      </QueryClientProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof meta>;

export const AdminWithWorkspaceSwitch: Story = {
  args: {},
};

export const LoadingBillingStatus: Story = {
  args: {
    billingStatus: { loading: true, isPro: false },
  },
};

export const PartialWithoutAvatar: Story = {
  args: {
    formattedUsername: null,
    contactEmail: undefined,
    userImageUrl: undefined,
  },
};

export const LongContentName: Story = {
  args: {
    displayName: 'Tim White And The Extremely Long Touring Band Name',
  },
};

export const PermissionDeniedFreePlan: Story = {
  args: {
    billingStatus: { loading: false, isPro: false },
    permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: false }),
  },
};

export const RtlLongName: Story = {
  ...LongContentName,
  decorators: [
    Story => (
      <QueryClientProvider client={queryClient}>
        <div dir='rtl' lang='ar' className='w-80'>
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
};

export const CreatorShell: Story = {
  args: {
    permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: false }),
    displayName: 'Artist Name',
    userInitials: 'AN',
    billingStatus: { loading: false, isPro: false },
  },
  play: async ({ canvasElement }) => {
    const menu = canvasElement.querySelector('[role="menu"]');
    if (menu) {
      const text = menu.textContent ?? '';
      if (text.includes('Switch Workspace')) {
        throw new Error('Creator menu must not show workspace switch');
      }
    }
    if (APP_SHELL_WORKSPACES.length < 2) {
      throw new Error('fixture expects multiple workspaces');
    }
  },
};

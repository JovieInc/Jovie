import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { withDashboardProviders } from '@/.storybook/dashboard-fixtures';
import { APP_ROUTES } from '@/constants/routes';
import { AppFlagProvider } from '@/lib/flags/client';
import { APP_FLAG_DEFAULTS } from '@/lib/flags/contracts';
import { SettingsSectionSwitcher } from './SettingsSectionSwitcher';

const meta = {
  title: 'Dashboard/Organisms/SettingsSectionSwitcher',
  component: SettingsSectionSwitcher,
  args: { title: 'Account' },
  parameters: {
    nextjs: { navigation: { pathname: APP_ROUTES.SETTINGS_ACCOUNT } },
  },
  decorators: [
    withDashboardProviders,
    Story => (
      <AppFlagProvider initialFlags={APP_FLAG_DEFAULTS}>
        <Story />
      </AppFlagProvider>
    ),
  ],
} satisfies Meta<typeof SettingsSectionSwitcher>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', {
      name: 'Account',
    });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const menu = await within(canvasElement.ownerDocument.body).findByRole(
      'menu'
    );
    await expect(
      within(menu).getByRole('menuitem', { name: 'Account' })
    ).toHaveAttribute('aria-current', 'page');
  },
};

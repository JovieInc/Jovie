import '@/styles/system-b-app.css';
import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LifeBuoy, LogOut, Settings } from 'lucide-react';
import { fn } from 'storybook/test';
import { AccountMenuHeader } from './AccountMenuHeader';
import { AccountMenuSheet } from './AccountMenuSheet';
import styles from './account-menu.module.css';
import {
  ACCOUNT_MENU_LABELS,
  ACCOUNT_MENU_ROW_CLASS,
} from './account-menu-row';

const meta = {
  title: 'Organisms/UserButton/AccountMenuSheet',
  component: AccountMenuSheet,
  args: {
    trigger: <Button>Account</Button>,
    open: true,
    onOpenChange: fn(),
    items: [
      {
        type: 'action',
        id: 'profile-card',
        label: 'Open profile for Tim White',
        onClick: fn(),
        className: styles.header,
        content: (
          <AccountMenuHeader
            displayName='Tim White'
            userInitials='TW'
            userImageUrl={undefined}
            formattedUsername='@tim'
            planName='Jovie Pro'
          />
        ),
      },
      {
        type: 'action',
        id: 'settings',
        label: ACCOUNT_MENU_LABELS.settings,
        icon: Settings,
        onClick: fn(),
        className: ACCOUNT_MENU_ROW_CLASS,
      },
      {
        type: 'submenu',
        id: 'help',
        label: ACCOUNT_MENU_LABELS.help,
        icon: LifeBuoy,
        className: ACCOUNT_MENU_ROW_CLASS,
        items: [
          {
            type: 'action',
            id: 'feedback',
            label: ACCOUNT_MENU_LABELS.feedback,
            onClick: fn(),
            className: ACCOUNT_MENU_ROW_CLASS,
          },
        ],
      },
      {
        type: 'action',
        id: 'sign-out',
        label: ACCOUNT_MENU_LABELS.signOut,
        icon: LogOut,
        onClick: fn(),
        className: ACCOUNT_MENU_ROW_CLASS,
      },
    ],
  },
} satisfies Meta<typeof AccountMenuSheet>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Open: Story = {};
export const Closed: Story = { args: { open: false } };
export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
export const Empty: Story = { args: { items: [] } };
export const LongContent: Story = {
  args: {
    items: meta.args.items.map(item =>
      item.id === 'profile-card'
        ? {
            ...item,
            label: 'Open profile for The Midnight Touring Orchestra',
            content: (
              <AccountMenuHeader
                displayName='The Midnight Touring Orchestra and Friends'
                userInitials='TM'
                userImageUrl={undefined}
                formattedUsername='@themidnighttouringorchestraandfriends'
                planName='Jovie Pro'
              />
            ),
          }
        : item
    ),
  },
};

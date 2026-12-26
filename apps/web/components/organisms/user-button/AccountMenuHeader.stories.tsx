import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  ACCOUNT_MENU_HEADER_ROW_CLASS,
  AccountMenuHeader,
} from './AccountMenuHeader';

const meta = {
  title: 'Organisms/UserButton/AccountMenuHeader',
  component: AccountMenuHeader,
  parameters: { layout: 'centered' },
  args: {
    displayName: 'Tim White',
    userInitials: 'TW',
    userImageUrl: undefined,
    formattedUsername: '@timwhite',
    planName: 'Jovie Pro',
  },
  decorators: [
    Story => (
      <div className='w-60 rounded-xl border border-subtle bg-surface-elevated p-1'>
        <div className={`flex items-center ${ACCOUNT_MENU_HEADER_ROW_CLASS}`}>
          <Story />
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof AccountMenuHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

const light = { themes: { themeOverride: 'light' } };

/** Pro account with a handle. */
export const ProWithHandle: Story = {};

/** No Pro entitlement: the free plan is shown. */
export const PermissionDeniedFreePlan: Story = { args: { planName: 'Free' } };

/** No handle: the plan takes the second line. */
export const PartialEmailFallback: Story = {
  args: { formattedUsername: null },
};

/** Neither handle nor plan: a single line, no empty spacer. */
export const EmptySecondaryLine: Story = {
  args: { formattedUsername: null, planName: null },
};

/** A long name truncates within the row. */
export const LongContentName: Story = {
  args: { displayName: 'Tim White And The Extremely Long Touring Band Name' },
};

/** Right-to-left with a long name: truncation mirrors. */
export const RtlLongName: Story = {
  ...LongContentName,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

export const ProWithHandleLight: Story = {
  ...ProWithHandle,
  parameters: light,
};
export const PartialEmailFallbackLight: Story = {
  ...PartialEmailFallback,
  parameters: light,
};

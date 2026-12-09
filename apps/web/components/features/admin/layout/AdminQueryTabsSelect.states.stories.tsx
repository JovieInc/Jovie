import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import { APP_ROUTES } from '@/constants/routes';
import { AdminQueryTabsSelect } from './AdminQueryTabsSelect';

/**
 * State coverage for the query-backed toolbar select; the default look lives
 * in AdminQueryTabsSelect.stories.tsx.
 */
const OPTIONS = [
  { value: 'roster', label: 'Roster' },
  { value: 'skills', label: 'Skills' },
  { value: 'memory', label: 'Memory' },
] as const;

const meta = {
  title: 'Features/Admin/Layout/AdminQueryTabsSelect States',
  component: AdminQueryTabsSelect,
  parameters: {
    layout: 'padded',
    nextjs: {
      navigation: {
        pathname: APP_ROUTES.ADMIN_SYSTEM,
        query: { tab: 'skills' },
      },
    },
  },
  args: { param: 'tab', value: 'skills', options: OPTIONS },
} satisfies Meta<typeof AdminQueryTabsSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no views configured, so the trigger falls back to the raw value. */
export const Empty: Story = {
  args: { options: [], value: 'skills' },
  play: async () => {
    await expect(screen.getByText('skills')).toBeVisible();
  },
};

/** Long content: long view labels truncate inside the toolbar trigger. */
export const LongContent: Story = {
  args: {
    value: 'skills',
    options: [
      {
        value: 'skills',
        label:
          'Skills, connectors, tools and memory for every workspace in the current organisation',
      },
      {
        value: 'roster',
        label:
          'Roster with every member, their role, their last activity and their outstanding requests',
      },
    ],
  },
  play: async () => {
    await expect(screen.getByText(/Skills, connectors, tools/)).toBeVisible();
  },
};

/** RTL overflow: Arabic view labels keep the chevron at the end edge. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    value: 'skills',
    options: [
      { value: 'skills', label: 'المهارات والموصلات' },
      { value: 'roster', label: 'قائمة الأعضاء' },
    ],
  },
  play: async () => {
    await expect(screen.getByText('المهارات والموصلات')).toBeVisible();
  },
};

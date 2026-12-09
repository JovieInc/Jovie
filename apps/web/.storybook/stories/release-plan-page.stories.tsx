import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import ReleasePlanPage from '@/app/app/(shell)/dashboard/release-plan/page';
import { AppFlagProvider } from '@/lib/flags/client';

/**
 * /app/dashboard/release-plan before a plan is generated: the EP's four
 * tracks and the plan summary, with the demo flag on as the live page needs.
 */
const meta = {
  title: 'Pages/Dashboard/Release Plan',
  component: ReleasePlanPage,
  parameters: { layout: 'fullscreen' },
  decorators: [
    function ReleasePlanFlag(Story) {
      return (
        <AppFlagProvider initialFlags={{ RELEASE_PLAN_DEMO: true }}>
          <Story />
        </AppFlagProvider>
      );
    },
  ],
} satisfies Meta<typeof ReleasePlanPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

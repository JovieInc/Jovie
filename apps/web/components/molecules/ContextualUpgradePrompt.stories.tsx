import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { Icon } from '@/components/atoms/Icon';
import { requireClaim } from '@/lib/billing/offer/claims';
import {
  LocalCheckoutApi,
  UpgradeQueryProvider,
} from '@/tests/fixtures/upgrade-checkout-story';
import { ContextualUpgradePrompt } from './ContextualUpgradePrompt';

const meta = {
  title: 'Molecules/ContextualUpgradePrompt',
  component: ContextualUpgradePrompt,
  parameters: {
    nextjs: { appDirectory: true, navigation: { pathname: '/app/releases' } },
    layout: 'padded',
  },
  decorators: [
    Story => (
      <UpgradeQueryProvider>
        <LocalCheckoutApi reply='server-error'>
          <Story />
        </LocalCheckoutApi>
      </UpgradeQueryProvider>
    ),
  ],
  args: {
    capability: 'canAccessFutureReleases',
    label: 'Smart Link Upgrade Prompt',
    work: { preview: 'Skyline Dreams' },
    availability: {
      reason: 'upgrade_needed',
      benefit: 'Share a countdown page so fans know when your music is out.',
    },
    continuation: {
      label: 'Continue With Free',
      detail: 'Your released smart links stay live.',
    },
    icon: <Icon aria-hidden='true' name='Sparkles' />,
    className: 'max-w-md',
  },
} satisfies Meta<typeof ContextualUpgradePrompt>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UpcomingRelease: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Skyline Dreams')).toBeVisible();
    await expect(
      await canvas.findByText(requireClaim('price.pro'))
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Continue With Free' })
    ).toBeVisible();
  },
};

export const SetupNeeded: Story = {
  args: {
    label: 'Pre-release Pages',
    work: { empty: 'No upcoming releases to preview.' },
    availability: {
      reason: 'setup_needed',
      detail: 'Add an upcoming release to set up a countdown page.',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('No upcoming releases to preview.')
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: /upgrade/i })
    ).not.toBeInTheDocument();
  },
};

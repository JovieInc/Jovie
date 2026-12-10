import { TooltipProvider } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import {
  fixtureInventory,
  fixturePacket,
  fixtureReceipt,
  fixtureRow,
} from '@/lib/ovie/certifications/fixtures';
import { CertificationDetailRail } from './CertificationDetailRail';

const reviewReady = fixtureRow('signup-golden-path');
const blocked = fixtureRow('claim-profile', {
  packet: fixturePacket('claim-profile', {
    visualProof: [fixtureReceipt('visual_proof', 'claim-visual', 'failed')],
  }),
});
const certified = fixtureInventory().rows[2] ?? null;

const meta = {
  title: 'Features/Admin/Certifications/CertificationDetailRail',
  component: CertificationDetailRail,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <TooltipProvider>
        <div className='flex min-h-180 justify-end bg-(--app-shell-content-surface) text-primary-token'>
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
  args: {
    row: reviewReady,
    onClose: fn(),
    onDecide: fn(async () => undefined),
    pendingDecision: null,
    decisionError: null,
  },
} satisfies Meta<typeof CertificationDetailRail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReviewReady: Story = {
  play: async ({ canvasElement }) => {
    const rail = within(canvasElement.ownerDocument.body).getByTestId(
      'certification-detail-rail'
    );
    const inspector = within(rail);
    await expect(
      inspector.getAllByRole('tab').map(tab => tab.textContent)
    ).toEqual(['Overview', 'Evidence', 'Activity']);
    await expect(inspector.getAllByTestId('stat-tile-value')).toHaveLength(3);
    await expect(
      inspector.getByRole('button', { name: 'Certify' })
    ).toBeVisible();
  },
};

export const Blocked: Story = {
  args: { row: blocked },
};

export const Certified: Story = {
  args: { row: certified },
};

export const DecisionError: Story = {
  args: {
    decisionError: 'The evidence changed since this page loaded.',
  },
};

export const Empty: Story = {
  args: { row: null },
};

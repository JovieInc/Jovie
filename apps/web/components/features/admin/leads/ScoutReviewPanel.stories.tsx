import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { eligible, lead, row } from './fixtures/scout';
import { ScoutReviewPanel } from './ScoutReviewPanel';

const meta = {
  title: 'Admin/Leads/Scout review',
  component: ScoutReviewPanel,
  args: { lead, row, busy: false, save: () => {} },
} satisfies Meta<typeof ScoutReviewPanel>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Unknown: Story = {};
export const Eligible: Story = { args: { row: eligible } };
export const Saving: Story = { args: { busy: true } };

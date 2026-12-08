import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseFaceApprovals } from './ReleaseFaceApprovals';

const meta = {
  title: 'Dashboard/Release Tasks/ReleaseFaceApprovals',
  component: ReleaseFaceApprovals,
  parameters: { layout: 'padded' },
  args: {
    initialFaces: { approved: [], unapproved: [] },
    initialRevision: 0,
    save: async ({ revision }) => ({ ok: true, revision: revision + 1 }),
  },
} satisfies Meta<typeof ReleaseFaceApprovals>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const SavedRoster: Story = {
  args: {
    initialFaces: {
      approved: ['Vocalist at 0:12'],
      unapproved: ['Crowd member at 0:38'],
    },
    initialRevision: 1,
  },
};

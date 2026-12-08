import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { ReleaseFaceApprovalsRenderFixture } from '@/lib/screen-cert/ReleaseFaceApprovalsRenderFixture';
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

export const ReleaseWorkflow: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <ReleaseFaceApprovalsRenderFixture />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('link', { name: 'Face Approvals' })
    ).toHaveAttribute(
      'href',
      '/app/releases/fixture-music-video/tasks#release-face-approvals-title'
    );
    const workspace = within(canvas.getByTestId('release-task-page'));
    const roster = within(
      workspace.getByRole('region', { name: 'Face Approvals' })
    );
    await expect(
      roster.getByRole('textbox', { name: /^Approved$/ })
    ).toHaveValue('Vocalist at 0:12');
    await expect(
      roster.getByRole('textbox', { name: /^Unapproved$/ })
    ).toHaveValue('Crowd member at 0:38');
    await userEvent.click(
      roster.getByRole('button', { name: 'Save Face Approvals' })
    );
    await expect(
      await roster.findByText('Face approvals saved.')
    ).toBeVisible();
  },
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { ReleaseFaceApprovalsProps } from './ReleaseFaceApprovals';
import { ReleaseFaceApprovals } from './ReleaseFaceApprovals';

const meta = {
  title: 'Dashboard/Release Tasks/ReleaseFaceApprovals/States',
  component: ReleaseFaceApprovals,
  parameters: { layout: 'padded' },
  args: {
    initialFaces: { approved: [], unapproved: [] },
    initialRevision: 0,
    save: (async ({ revision }: { revision: number }) => ({
      ok: true,
      revision: revision + 1,
    })) as ReleaseFaceApprovalsProps['save'],
  },
  decorators: [
    function FaceApprovalsFrameDecorator(Story) {
      return (
        <div className='w-full max-w-2xl bg-page p-4 text-primary-token'>
          <Story />
        </div>
      );
    },
  ],
} satisfies Meta<typeof ReleaseFaceApprovals>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the save is in flight, so the roster is busy and read-only. */
export const LoadingSave: Story = {
  args: { save: () => new Promise<never>(() => {}) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save Face Approvals' })
    );
    await expect(await canvas.findByText('Saving…')).toBeVisible();
  },
};

/** Error: the roster is rejected before it reaches the server. */
export const ErrorValidation: Story = {
  args: {
    initialFaces: {
      approved: Array.from({ length: 200 }, (_, i) => `Face ${i + 1}`),
      unapproved: [],
    },
    initialRevision: 1,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save Face Approvals' })
    );
    await expect(canvas.getByRole('status')).not.toBeEmptyDOMElement();
  },
};

/** Error: the save answered with a refusal and the message is shown. */
export const ErrorSaveRefused: Story = {
  args: {
    save: async () => ({
      ok: false,
      message: 'Someone else edited the roster.',
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save Face Approvals' })
    );
    await expect(
      await canvas.findByText('Someone else edited the roster.')
    ).toBeVisible();
  },
};

/** Long content: long face labels wrap inside their columns. */
export const LongContentLabels: Story = {
  args: {
    initialFaces: {
      approved: [
        'Lead vocalist, close-up from the bridge at 0:12 through the final chorus',
        'Crowd member in the front row, visible at 0:38 and again at 2:04',
      ],
      unapproved: [
        'Session guitarist visible in the reflection at 1:19, permission pending',
      ],
    },
    initialRevision: 2,
  },
};

/** Offline: the save never reaches the server and the roster reports it. */
export const OfflineSaveFailed: Story = {
  args: {
    save: () => Promise.reject(new TypeError('Failed to fetch')),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save Face Approvals' })
    );
    await expect(
      await canvas.findByText('Could not save face approvals. Try again.')
    ).toBeVisible();
  },
};

/**
 * Permission denied: while a save is pending the roster is read-only, so a
 * viewer cannot change permissions that are already being committed.
 */
export const PermissionDeniedReadOnly: Story = {
  args: {
    initialFaces: { approved: ['Vocalist at 0:12'], unapproved: [] },
    save: () => new Promise(() => {}),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Save Face Approvals' })
    );
    await expect(
      canvas.getByRole('textbox', { name: /^Approved$/ })
    ).toHaveAttribute('readonly');
  },
};

/** Rtl: the roster mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: {
    initialFaces: {
      approved: ['مغني رئيسي عند ٠:١٢'],
      unapproved: ['عضو جمهور عند ٠:٣٨'],
    },
    initialRevision: 1,
  },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};

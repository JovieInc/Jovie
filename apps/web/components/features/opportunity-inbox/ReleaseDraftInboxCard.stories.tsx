import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { userEvent, within } from 'storybook/test';
import '@/styles/system-b-app.css';
import { ReleaseDraftInboxCard } from './ReleaseDraftInboxCard';
import {
  draftedBeforeChecks,
  heldPost,
  sentText,
  stoppedText,
  textDraft,
  unconfirmedText,
} from './release-draft-inbox-fixtures';

const meta = {
  title: 'Features/Opportunity Inbox/Release Draft Card',
  component: ReleaseDraftInboxCard,
  parameters: { layout: 'fullscreen' },
  decorators: [
    function MetaDecorator(Story) {
      return (
        <div className='mx-auto w-full max-w-3xl bg-surface-page p-6'>
          <Story />
        </div>
      );
    },
  ],
  args: { item: textDraft },
} satisfies Meta<typeof ReleaseDraftInboxCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FanText: Story = {};

/** An approval that sent nothing because the release link failed. */
export const HeldBrokenLink: Story = { args: { item: heldPost } };

/** Written before approvals checked links and dates: reject only. */
export const DraftedBeforeChecks: Story = {
  args: { item: draftedBeforeChecks },
};

/** Sending started with no recorded result: some texts may be out. */
export const SendUnconfirmed: Story = { args: { item: unconfirmedText } };

/** The send finished before the item closed. */
export const Sent: Story = { args: { item: sentText } };

/** The send stopped part way: no retry from the inbox. */
export const SendStopped: Story = { args: { item: stoppedText } };

/** The explicit send step before a fan text goes out. */
export const SendConfirm: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Approve' })
    );
  },
};

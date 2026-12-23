import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/system-b-app.css';
import { ReleaseDraftInboxSection } from './ReleaseDraftInboxSection';
import {
  draftedBeforeChecks,
  heldPost,
  textDraft,
} from './release-draft-inbox-fixtures';

const meta = {
  title: 'Features/Opportunity Inbox/Release Drafts Section',
  component: ReleaseDraftInboxSection,
  parameters: { layout: 'fullscreen' },
  decorators: [
    function MetaDecorator(Story) {
      return (
        <div className='system-b-opportunity-inbox-page bg-surface-page'>
          <Story />
        </div>
      );
    },
  ],
  args: { items: [textDraft, heldPost, draftedBeforeChecks] },
} satisfies Meta<typeof ReleaseDraftInboxSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A ready fan text, a held post and a draft written before the checks. */
export const Mixed: Story = {};

/** No open drafts: the section renders nothing. */
export const Empty: Story = { args: { items: [] } };

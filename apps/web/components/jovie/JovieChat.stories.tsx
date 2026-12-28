import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { CHAT_EMPTY_SAMPLE_STORAGE_KEY } from './chat-empty-starters';
import { ChatEmptyStateComposerRegion } from './components/ChatEmptyStateComposerRegion';
import { JovieChat } from './JovieChat';
import {
  ErrorInlineRetry,
  LoadingSkeleton,
  LockedUploadsOverQuota,
  LongContentCollapsedFailures,
  OfflineInlineRetry,
} from './JovieChatSections.stories';

function StoryComposerDock() {
  return (
    <label className='system-b-chat-content-shell block rounded-2xl bg-surface-1 px-3 py-2 text-sm text-secondary-token'>
      Message
      <textarea
        className='mt-1 w-full resize-none bg-transparent text-primary-token'
        rows={2}
        placeholder='Ask anything'
        aria-label='Message'
      />
    </label>
  );
}

const meta = {
  title: 'Jovie/JovieChat',
  component: JovieChat,
  parameters: {
    layout: 'fullscreen',
    jovie: { uncoveredProps: ['isLoading'] },
  },
  args: {
    ambientOwnedByShell: true,
  },
  decorators: [
    Story => {
      try {
        sessionStorage.removeItem(CHAT_EMPTY_SAMPLE_STORAGE_KEY);
      } catch {
        // Story extraction can run without Web Storage.
      }
      return (
        <div className='min-h-96 bg-base p-6'>
          <Story />
        </div>
      );
    },
  ],
} satisfies Meta<typeof JovieChat>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyJustAsk: Story = {
  render: () => (
    <ChatEmptyStateComposerRegion
      stableDocked
      showDockedWelcome
      onSelectSample={fn()}
    >
      <StoryComposerDock />
    </ChatEmptyStateComposerRegion>
  ),
};

// These sections own the rendered states. Reuse their fixtures so the chat
// catalog and the section catalog exercise the same UI.
export const LoadingConversation: Story = { render: LoadingSkeleton.render };
export const ErrorRetry: Story = { render: ErrorInlineRetry.render };
export const OfflineRetry: Story = { render: OfflineInlineRetry.render };
export const LongContent: Story = {
  render: LongContentCollapsedFailures.render,
};
export const PermissionDeniedUploads: Story = {
  render: LockedUploadsOverQuota.render,
};

export const RtlJustAsk: Story = {
  ...EmptyJustAsk,
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='mx-auto max-w-xs'>
        <Story />
      </div>
    ),
  ],
};

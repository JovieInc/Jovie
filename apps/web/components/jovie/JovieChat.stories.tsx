import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fn } from 'storybook/test';
import { queryKeys } from '@/lib/queries/keys';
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
    (Story, context) => {
      try {
        sessionStorage.removeItem(CHAT_EMPTY_SAMPLE_STORAGE_KEY);
      } catch {
        // Story extraction can run without Web Storage.
      }
      if (context.args.enableDocumentFocus) return <Story />;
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

export const DocumentThread: Story = {
  args: { enableDocumentFocus: true },
  render: args => {
    const id = 'document-thread';
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(queryKeys.chat.conversation(id), {
      conversation: { id, title: 'Profile link' },
      messages: Array.from({ length: 24 }, (_, index) => ({
        id: `reply-${index}`,
        role: index % 2 ? 'user' : 'assistant',
        content:
          index === 0 ? 'Checking @paperharbor.' : `Profile draft ${index}`,
        createdAt: new Date(2026, 0, 1, 12, index).toISOString(),
      })),
      hasMore: false,
    });
    return (
      <QueryClientProvider client={client}>
        <div className='h-dvh'>
          <JovieChat {...args} conversationId={id} />
        </div>
      </QueryClientProvider>
    );
  },
};

'use client';

import { Button, ConfirmDialog } from '@jovie/ui';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppSearchField } from '@/components/molecules/AppSearchField';
import { EmptyState } from '@/components/molecules/EmptyState';
import { PageShell } from '@/components/organisms/PageShell';
import { PageToolbar } from '@/components/organisms/table';
import {
  readThreadReadState,
  type SidebarThread,
  SidebarThreadRow,
  toSidebarThread,
  writeThreadReadState,
} from '@/components/shell/SidebarThreadsSection';
import { useChatThreadContextMenu } from '@/components/shell/useChatThreadContextMenu';
import { APP_ROUTES } from '@/constants/routes';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { useDeleteConversationMutation } from '@/lib/queries';
import { useChatConversationsQuery } from '@/lib/queries/useChatConversationsQuery';

const THREAD_LIMIT = 50;

function ChatListSkeleton() {
  const skeletonRows = ['a', 'b', 'c', 'd', 'e', 'f'];

  return (
    <div
      className='space-y-1.5'
      role='status'
      aria-live='polite'
      aria-label='Loading Chats'
    >
      {skeletonRows.map(rowId => (
        <div
          key={`chat-skeleton-${rowId}`}
          className='flex h-7 items-center gap-2 rounded-full px-2.5'
        >
          <div className='h-1.5 w-1.5 shrink-0 rounded-full skeleton motion-reduce:animate-none' />
          <div className='h-3.5 w-full max-w-72 rounded-sm skeleton motion-reduce:animate-none' />
        </div>
      ))}
    </div>
  );
}

export function ChatsEmptyState({
  query,
  onClearQuery,
}: Readonly<{ query: string; onClearQuery?: () => void }>) {
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;

  return (
    <EmptyState
      variant={hasQuery ? 'search' : 'default'}
      heading={hasQuery ? `No Chats Match "${trimmedQuery}"` : 'No Chats Yet'}
      description={
        hasQuery
          ? 'Try a different phrase.'
          : 'Your conversations with Jovie live here.'
      }
      action={
        hasQuery && onClearQuery
          ? { label: 'Clear Search', onClick: onClearQuery }
          : { href: APP_ROUTES.CHAT, label: 'New Chat' }
      }
      presentation='workspace'
      className='min-h-72'
      testId='chats-empty-state'
    />
  );
}

export function ChatsPageClient() {
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [threadReadAtById, setThreadReadAtById] =
    useState<Record<string, string>>(readThreadReadState);
  const notifications = useNotifications();
  const deleteConversation = useDeleteConversationMutation();
  const { onThreadContextMenu, contextMenuOverlay } =
    useChatThreadContextMenu();

  const {
    data: conversations,
    isLoading,
    isError,
    error,
    refetch,
  } = useChatConversationsQuery({
    limit: THREAD_LIMIT,
  });

  useEffect(() => {
    if (!conversations || conversations.length === 0) return;

    setThreadReadAtById(previous => {
      if (Object.keys(previous).length > 0) return previous;

      const baseline = Object.fromEntries(
        conversations.map(conversation => [
          conversation.id,
          conversation.updatedAt,
        ])
      );
      writeThreadReadState(baseline);
      return baseline;
    });
  }, [conversations]);

  const sidebarThreads = useMemo<SidebarThread[]>(
    () =>
      (conversations ?? [])
        .map(conversation =>
          toSidebarThread(conversation, {
            readAt: threadReadAtById[conversation.id],
          })
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [conversations, threadReadAtById]
  );

  const normalizedQuery = query.trim().toLowerCase();
  const trimmedQuery = query.trim();
  const filteredThreads = useMemo(
    () =>
      normalizedQuery.length === 0
        ? sidebarThreads
        : sidebarThreads.filter(thread => {
            const haystack = `${thread.title} ${thread.status}`.toLowerCase();
            return haystack.includes(normalizedQuery);
          }),
    [normalizedQuery, sidebarThreads]
  );

  const unreadCount = sidebarThreads.filter(thread => thread.unread).length;

  const handleDeleteAll = useCallback(async () => {
    if (sidebarThreads.length === 0) return;

    const results = await Promise.allSettled(
      sidebarThreads.map(thread =>
        deleteConversation.mutateAsync({ conversationId: thread.id })
      )
    );
    if (results.some(result => result.status === 'rejected')) {
      notifications.error('Could not delete all chats');
    } else {
      notifications.success('All chats deleted');
    }
  }, [deleteConversation, notifications, sidebarThreads]);

  return (
    <PageShell
      data-testid='chats-page'
      className='h-full'
      frame='content-container'
      contentPadding='none'
      surfaceMode='default'
      toolbar={
        <PageToolbar
          className='border-b border-subtle'
          start={
            <AppSearchField
              value={query}
              onChange={setQuery}
              inputRef={searchInputRef}
              placeholder='Search chats'
              ariaLabel='Search Chats'
              className='max-w-2xl flex-1'
            />
          }
          end={
            <>
              {sidebarThreads.length > 0 ? (
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  onClick={() => setDeleteAllOpen(true)}
                >
                  Delete All Chats…
                </Button>
              ) : null}
              <Button asChild variant='secondary' size='sm'>
                <Link href={APP_ROUTES.CHAT}>New Chat</Link>
              </Button>
            </>
          }
        />
      }
    >
      <div className='flex h-full min-h-0 flex-col'>
        <div className='shrink-0 border-b border-subtle px-3 py-2'>
          <div className='flex flex-wrap items-center gap-3 text-2xs text-tertiary-token'>
            <span>{sidebarThreads.length} chats</span>
            <span className='inline-flex items-center gap-1'>
              <Search className='h-3 w-3' />
              Search is local to chat titles and statuses
            </span>
            {unreadCount > 0 ? <span>{unreadCount} unread</span> : null}
          </div>
        </div>

        <div className='min-h-0 flex-1 overflow-y-auto px-3 py-3'>
          {isLoading ? (
            <ChatListSkeleton />
          ) : isError ? (
            <PageErrorState
              title='Unable to load chats'
              message='We could not load your recent chats. Retry the request or refresh the page.'
              error={error instanceof Error ? error : undefined}
              actionLabel='Retry load'
              onRetry={() => {
                refetch();
              }}
            />
          ) : filteredThreads.length === 0 ? (
            <ChatsEmptyState
              query={trimmedQuery}
              onClearQuery={() => {
                setQuery('');
                // Clear Search unmounts with the empty state; keep focus.
                searchInputRef.current?.focus();
              }}
            />
          ) : (
            <div className='space-y-1.5'>
              {filteredThreads.map(thread => (
                <SidebarThreadRow
                  key={thread.id}
                  thread={thread}
                  active={false}
                  unread={!!thread.unread}
                  onThreadContextMenu={onThreadContextMenu}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={deleteAllOpen}
        onOpenChange={setDeleteAllOpen}
        title='Delete all chats?'
        body={`All messages in these ${sidebarThreads.length} chats are gone for good.`}
        confirmLabel='Delete All'
        variant='destructive'
        onConfirm={handleDeleteAll}
        isLoading={deleteConversation.isPending}
      />
      {contextMenuOverlay}
    </PageShell>
  );
}

export { ChatsPageClient as ThreadsPageClient };

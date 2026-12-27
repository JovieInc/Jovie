'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from '@jovie/ui';
import { Ellipsis } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SidebarContext } from '@/components/shell/SidebarContext';
import { getSidebarNavRowClassName } from '@/components/shell/SidebarNavItem';
import {
  readThreadReadState,
  writeThreadReadState,
} from '@/components/shell/sidebar-thread-status';
import { useChatThreadContextMenu } from '@/components/shell/useChatThreadContextMenu';
import {
  type ShellSidebarOverride,
  useRegisterShellSidebarOverride,
} from '@/contexts/ShellSidebarOverrideContext';
import { isChatThreadSurfacePath } from '@/lib/chat/sync-chat-thread-url';
import { useChatConversationsQuery } from '@/lib/queries/useChatConversationsQuery';
import { cn } from '@/lib/utils';
import {
  buildChatHistoryRows,
  type ChatHistoryRow,
  chatHistoryRowMatches,
  FILTER_CHATS_LABEL,
  getChatHistoryEmptyMessage,
  getChatThreadIdFromPath,
} from './chat-history-switcher';

export function ChatSidebarIndex({
  conversationId,
  emptyHistory,
}: Readonly<{ conversationId: string | null; emptyHistory: boolean }>) {
  const pathname = usePathname();
  const sidebar = useContext(SidebarContext);
  const activeId = conversationId ?? getChatThreadIdFromPath(pathname);
  const enabled =
    isChatThreadSurfacePath(pathname) &&
    sidebar?.state === 'open' &&
    !sidebar.isMobile;
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const override = useMemo<ShellSidebarOverride | null>(
    () =>
      enabled
        ? {
            key: 'chat-contextual-index',
            layout: 'contextual',
            search: emptyHistory
              ? undefined
              : {
                  label: FILTER_CHATS_LABEL,
                  placeholder: FILTER_CHATS_LABEL,
                  value: query,
                  onChange: setQuery,
                  onKeyDown(event) {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      event.stopPropagation();
                      if (query) setQuery('');
                      else event.currentTarget.blur();
                      return;
                    }
                    const links = list.current?.querySelectorAll('a');
                    if (!links?.length) return;
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      links[0].click();
                    }
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault();
                      links[
                        event.key === 'ArrowDown' ? 0 : links.length - 1
                      ].focus();
                    }
                  },
                },
            content: emptyHistory ? null : (
              <div ref={list}>
                <ChatSidebarList query={query} activeId={activeId} />
              </div>
            ),
          }
        : null,
    [enabled, query, activeId, emptyHistory]
  );
  useRegisterShellSidebarOverride(override);
  return null;
}

function ChatSidebarList({
  query,
  activeId,
}: Readonly<{ query: string; activeId: string | null }>) {
  const { data, isLoading, isError, isPaused, refetch } =
    useChatConversationsQuery({ limit: 50 });
  const { buildMenuItems } = useChatThreadContextMenu({
    activeThreadId: activeId,
  });
  const [readAtById, setReadAtById] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!data?.length) return;
    const read = readThreadReadState();
    if (!Object.keys(read).length) {
      for (const chat of data) read[chat.id] = chat.updatedAt;
    }
    const active = data.find(chat => chat.id === activeId);
    if (active) read[active.id] = active.updatedAt;
    writeThreadReadState(read);
    setReadAtById(read);
  }, [data, activeId]);
  const rows = buildChatHistoryRows(data ?? [], {
    activeId,
    readAtById,
  }).filter(row => chatHistoryRowMatches(row.title, query));
  const failed = Boolean((isError || isPaused) && !data);
  if (isLoading && !data)
    return (
      <div
        role='status'
        className='flex h-(--app-shell-sidebar-row-height) items-center px-2 text-xs text-tertiary-token'
      >
        Loading chats…
      </div>
    );
  const message = getChatHistoryEmptyMessage({
    query: data?.length ? query : '',
    isError: failed,
  });
  if (!rows.length && !message) return null;
  if (!rows.length)
    return (
      <p
        role='status'
        className='flex h-(--app-shell-sidebar-row-height) items-center gap-1 px-2 text-xs text-tertiary-token'
      >
        {message}
        {failed ? (
          <Button size='sm' variant='ghost' onClick={() => void refetch()}>
            Retry
          </Button>
        ) : null}
      </p>
    );
  const groups: Record<string, ChatHistoryRow[]> = { Today: [], Earlier: [] };
  const today = new Date(Date.now()).toDateString();
  for (const row of rows)
    groups[
      new Date(row.updatedAt).toDateString() === today ? 'Today' : 'Earlier'
    ].push(row);
  return (
    <div data-testid='chat-contextual-index'>
      {Object.entries(groups).map(([label, chats]) =>
        chats.length ? (
          <section key={label} aria-label={label}>
            <h3 className='text-balance flex h-(--app-shell-sidebar-row-height) items-center px-2 text-xs font-medium text-sidebar-muted'>
              {label}
            </h3>
            {chats.map(row => (
              <div
                key={row.id}
                className='group/chat relative flex h-(--app-shell-sidebar-row-height) items-center'
              >
                <Link
                  href={row.href}
                  prefetch={false}
                  aria-current={row.active ? 'page' : undefined}
                  className={getSidebarNavRowClassName({
                    active: row.active,
                    calm: true,
                    className: 'press flex min-w-0 gap-1.5 ps-2 pe-7',
                  })}
                >
                  {row.unread ? (
                    <span
                      aria-hidden='true'
                      className='size-1.5 shrink-0 rounded-full bg-current'
                    />
                  ) : null}
                  <span className={cn('truncate', row.unread && 'font-medium')}>
                    {row.title}
                  </span>
                  {row.unread ? (
                    <span className='sr-only'>, unread</span>
                  ) : null}
                </Link>
                <DropdownMenu>
                  <span
                    className={cn(
                      'absolute end-1 flex',
                      !row.active &&
                        'opacity-0 group-hover/chat:opacity-100 group-focus-within/chat:opacity-100 has-aria-expanded:opacity-100'
                    )}
                  >
                    <DropdownMenuTrigger asChild>
                      <IconButton
                        ariaLabel={`Chat options for ${row.title}`}
                        variant='ghost'
                        size='xs'
                      >
                        <Ellipsis className='size-3.5' aria-hidden='true' />
                      </IconButton>
                    </DropdownMenuTrigger>
                  </span>
                  <DropdownMenuContent align='end'>
                    {buildMenuItems(row).map(
                      ({ label: action, icon: Icon, onSelect }) => (
                        <DropdownMenuItem key={action} onSelect={onSelect}>
                          {Icon ? <Icon className='size-3.5' /> : null}
                          {action}
                        </DropdownMenuItem>
                      )
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </section>
        ) : null
      )}
    </div>
  );
}

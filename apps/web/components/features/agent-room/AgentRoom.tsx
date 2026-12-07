'use client';

import type {
  AgentRoomAgentView,
  AgentRoomEventView,
  AgentRoomView,
} from '@jovie/agent-transport-contracts/agent-room';
import { Button, NativeSelect } from '@jovie/ui';
import Image from 'next/image';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Components } from 'streamdown';
import { HudStatusPill } from '@/app/app/(shell)/admin/ops/HudStatusPill';
import { ChatMarkdown } from '@/components/jovie/components/ChatMarkdown';
import { Dialog, DialogBody, DialogTitle } from '@/components/organisms/Dialog';
import { UnifiedTable } from '@/components/organisms/table/organisms/UnifiedTable';
import type { ColumnDef } from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';
import {
  AgentRoomComposer,
  type AgentRoomComposerProps,
} from './AgentRoomComposer';
import { AGENT_PRESENCE_LABEL, AGENT_PRESENCE_TONE } from './AgentRoster';

export function roomTimeAgo(at: string | null, now: string): string {
  if (!at) return 'never';
  const minutes = Math.max(
    0,
    Math.floor((Date.parse(now) - Date.parse(at)) / 60_000)
  );
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function RoomTime({
  at,
  now,
}: {
  readonly at: string | null;
  readonly now: string;
}) {
  return at ? <time dateTime={at}>{roomTimeAgo(at, now)}</time> : 'never';
}

function eventParticipants(event: AgentRoomEventView) {
  return event.toName
    ? `${event.agentName} → ${event.toName}`
    : event.agentName;
}

function eventSubject(event: AgentRoomEventView) {
  return [event.thread.ref, event.thread.title].filter(Boolean).join(' · ');
}

/** Lazy inline image; click/Enter opens the full-size dialog. Streamdown's
 * urlTransform already stripped unsafe schemes; a missing src renders nothing. */
function RoomMarkdownImage({
  src,
  alt,
}: {
  readonly src?: string | Blob;
  readonly alt?: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  if (!src || typeof src !== 'string') return null;
  return (
    <>
      <Button
        variant='ghost'
        size='sm'
        className='max-w-full cursor-zoom-in'
        aria-label={alt ? `Open image: ${alt}` : 'Open image fullscreen'}
        onClick={() => setZoomed(true)}
      >
        <Image
          src={src}
          alt={alt ?? ''}
          width={960}
          height={540}
          unoptimized
          loading='lazy'
          className='h-auto max-h-64 max-w-full object-contain'
        />
      </Button>
      <Dialog open={zoomed} onClose={() => setZoomed(false)} size='5xl'>
        <DialogTitle>
          <span className='block truncate'>{alt || 'Attached image'}</span>
        </DialogTitle>
        <DialogBody>
          {zoomed && (
            <Image
              src={src}
              alt={alt ?? ''}
              width={1920}
              height={1080}
              unoptimized
              className='h-auto max-h-96 w-full object-contain'
            />
          )}
        </DialogBody>
      </Dialog>
    </>
  );
}

/** Message detail renders the full body as markdown, with owned images. */
const ROOM_MARKDOWN_COMPONENTS: Components = {
  img: ({ src, alt }) => <RoomMarkdownImage src={src} alt={alt} />,
};

function activityColumns(now: string): ColumnDef<AgentRoomEventView>[] {
  return [
    {
      id: 'participants',
      accessorFn: eventParticipants,
      header: 'From → To',
      size: 145,
    },
    {
      id: 'subject',
      accessorFn: eventSubject,
      header: 'Issue',
      size: 170,
      cell: ({ row }) => (
        <span className='block truncate'>{eventSubject(row.original)}</span>
      ),
    },
    {
      accessorKey: 'excerpt',
      header: 'Message',
      size: 220,
      cell: ({ row }) => (
        <span className='block truncate'>
          {row.original.kind === 'error' ? 'Failed · ' : ''}
          {row.original.excerpt}
        </span>
      ),
    },
    {
      accessorKey: 'at',
      header: 'Time',
      size: 100,
      cell: ({ row }) => <RoomTime at={row.original.at} now={now} />,
    },
  ];
}

function agentColumns(now: string): ColumnDef<AgentRoomAgentView>[] {
  return [
    { accessorKey: 'name', header: 'Agent', size: 140 },
    { accessorKey: 'role', header: 'Role', size: 160 },
    {
      accessorKey: 'presence',
      header: 'Status',
      size: 110,
      cell: ({ row }) => {
        const presence = row.original.presence;
        return (
          <HudStatusPill
            label={AGENT_PRESENCE_LABEL[presence]}
            tone={AGENT_PRESENCE_TONE[presence]}
          />
        );
      },
    },
    {
      id: 'work',
      accessorFn: agent =>
        agent.lastThread?.title ?? agent.lastThread?.ref ?? 'No Activity',
      header: 'Latest Work',
      size: 210,
    },
    {
      accessorKey: 'lastAt',
      header: 'Last Seen',
      size: 100,
      cell: ({ row }) => <RoomTime at={row.original.lastAt} now={now} />,
    },
  ];
}

function ThreadLink({
  thread,
  eventId,
}: {
  readonly thread: AgentRoomEventView['thread'];
  readonly eventId?: string;
}) {
  const commentId = eventId?.split(':')[1];
  return thread.url ? (
    <a
      className='text-primary-token underline underline-offset-2'
      href={
        commentId
          ? `${thread.url.split('#')[0]}#comment-${encodeURIComponent(commentId)}`
          : thread.url
      }
      target='_blank'
      rel='noreferrer'
    >
      {thread.ref}
    </a>
  ) : (
    <span>{thread.ref}</span>
  );
}

type RoomComposer = Omit<
  AgentRoomComposerProps,
  'agents' | 'initialAgentId'
> & {
  readonly agents: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly threadRef: string;
  }>;
};

export interface AgentRoomProps {
  readonly view: AgentRoomView;
  readonly unavailableReason?: string | null;
  readonly composer?: RoomComposer | null;
}

type RoomSelection =
  | { readonly kind: 'activity' | 'agent'; readonly id: string }
  | { readonly kind: 'compose' };

export function AgentRoom({
  view,
  unavailableReason,
  composer,
}: Readonly<AgentRoomProps>) {
  const now = view.generatedAt;
  const rosterColumns = useMemo(() => agentColumns(now), [now]);
  const feedColumns = useMemo(() => activityColumns(now), [now]);
  const [showRoster, setShowRoster] = useState(false);
  const [agentFilter, setAgentFilter] = useState('');
  const [selection, setSelection] = useState<RoomSelection | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const restoreRow = useRef<string>(null);
  const newMessage = useRef<HTMLButtonElement>(null);
  const restoreCompose = useRef(false);

  const event =
    selection?.kind === 'activity'
      ? view.events.find(entry => entry.id === selection.id)
      : undefined;
  const agent =
    selection?.kind === 'agent'
      ? view.agents.find(entry => entry.id === selection.id)
      : undefined;
  const composing = selection?.kind === 'compose' && composer;
  const detailOpen = Boolean(event || agent || composing);
  const replyTo =
    event &&
    composer?.agents.find(
      entry =>
        entry.id === event.agentId && entry.threadRef === event.thread.ref
    );
  const activity = view.events.filter(
    entry =>
      !agentFilter || entry.agentId === agentFilter || entry.to === agentFilter
  );

  useLayoutEffect(() => {
    if (selection) {
      detailTitle.current?.focus();
      return;
    }
    if (restoreCompose.current) {
      restoreCompose.current = false;
      newMessage.current?.focus();
    }
    if (restoreRow.current) {
      const row = Array.from(
        grid.current?.querySelectorAll<HTMLElement>('[data-testid]') ?? []
      ).find(element => element.dataset.testid === restoreRow.current);
      restoreRow.current = null;
      row?.focus();
    }
  }, [selection]);

  function closeDetail() {
    if (selection?.kind === 'compose') restoreCompose.current = true;
    else if (selection) restoreRow.current = `room-row-${selection.id}`;
    setSelection(null);
    setReplyOpen(false);
  }

  function switchGrid(roster: boolean) {
    setSelection(null);
    setReplyOpen(false);
    setShowRoster(roster);
  }

  return (
    <div
      className='flex min-h-0 flex-1 flex-col'
      data-testid='agent-room'
      data-room-id={view.roomId}
    >
      <div
        className={cn(
          'flex flex-wrap items-center gap-2 pb-3',
          detailOpen && 'hidden lg:flex'
        )}
      >
        <Button
          size='sm'
          variant='ghost'
          aria-pressed={!showRoster}
          onClick={() => switchGrid(false)}
        >
          Activity
        </Button>
        <Button
          size='sm'
          variant='ghost'
          aria-pressed={showRoster}
          onClick={() => switchGrid(true)}
        >
          Roster
        </Button>
        {!showRoster && (
          <NativeSelect
            aria-label='Filter By Agent'
            className='w-auto max-w-full'
            placeholder='All agents'
            options={view.agents.map(entry => ({
              value: entry.id,
              label: entry.name,
            }))}
            value={agentFilter}
            onChange={change => {
              setSelection(null);
              setReplyOpen(false);
              setAgentFilter(change.target.value);
            }}
          />
        )}
        {composer && (
          <Button
            ref={newMessage}
            size='sm'
            className='ml-auto'
            onClick={() => {
              setReplyOpen(false);
              setSelection({ kind: 'compose' });
            }}
          >
            New Message
          </Button>
        )}
      </div>
      {unavailableReason && (
        <p role='status' className='pb-3 text-app text-secondary-token'>
          {unavailableReason}
        </p>
      )}
      <div className='flex min-h-0 flex-1'>
        <div
          ref={grid}
          className={cn(
            'min-w-0 flex-1 overflow-hidden',
            detailOpen && 'hidden lg:block'
          )}
        >
          {showRoster ? (
            <UnifiedTable
              key='roster'
              data={[...view.agents]}
              columns={rosterColumns}
              containerClassName='h-full'
              getRowId={entry => entry.id}
              getRowTestId={entry => `room-row-${entry.id}`}
              isRowSelected={entry => entry.id === agent?.id}
              onRowClick={entry =>
                setSelection({ kind: 'agent', id: entry.id })
              }
              caption='Agent roster'
              columnSizing='schema'
              rowMode='dense'
              columnSnap={false}
              enableVirtualization={false}
              emptyState={<p role='status'>No agents in the roster.</p>}
            />
          ) : (
            <UnifiedTable
              key='activity'
              data={activity}
              columns={feedColumns}
              containerClassName='h-full'
              getRowId={entry => entry.id}
              getRowTestId={entry => `room-row-${entry.id}`}
              isRowSelected={entry => entry.id === event?.id}
              onRowClick={entry => {
                setReplyOpen(false);
                setSelection({ kind: 'activity', id: entry.id });
              }}
              caption='Fleet activity'
              columnSizing='schema'
              rowMode='dense'
              columnSnap={false}
              enableVirtualization={false}
              emptyState={
                unavailableReason ? (
                  <span />
                ) : (
                  <p role='status'>
                    {agentFilter
                      ? 'No activity for this agent.'
                      : 'No fleet messages yet.'}
                  </p>
                )
              }
            />
          )}
        </div>
        {detailOpen && (
          <section
            aria-label='Room Detail'
            className='min-w-0 flex-1 overflow-y-auto lg:w-96 lg:flex-none lg:border-l lg:border-subtle'
          >
            <div className='space-y-3 px-3 pb-3'>
              <Button size='sm' variant='ghost' onClick={closeDetail}>
                <span className='lg:hidden'>Back</span>
                <span className='hidden lg:inline'>Close Detail</span>
              </Button>
              <h2
                ref={detailTitle}
                tabIndex={-1}
                className='break-words text-balance text-app font-semibold'
              >
                {event ? eventSubject(event) : (agent?.name ?? 'New Message')}
              </h2>
              {event && (
                <>
                  <p className='text-app text-secondary-token'>
                    {eventParticipants(event)} ·{' '}
                    <RoomTime at={event.at} now={view.generatedAt} />
                  </p>
                  {event.kind === 'error' && (
                    <HudStatusPill label='Failed' tone='bad' />
                  )}
                  <ChatMarkdown
                    content={event.body ?? event.excerpt}
                    className='break-words'
                    components={ROOM_MARKDOWN_COMPONENTS}
                  />
                  <ThreadLink thread={event.thread} eventId={event.id} />
                  {replyTo && !replyOpen && (
                    <Button
                      size='sm'
                      variant='secondary'
                      onClick={() => setReplyOpen(true)}
                    >
                      Reply
                    </Button>
                  )}
                </>
              )}
              {agent && (
                <>
                  <p className='text-app text-secondary-token'>{agent.role}</p>
                  <HudStatusPill
                    label={AGENT_PRESENCE_LABEL[agent.presence]}
                    tone={AGENT_PRESENCE_TONE[agent.presence]}
                  />
                  <p className='text-app text-secondary-token'>
                    Last Seen{' '}
                    <RoomTime at={agent.lastAt} now={view.generatedAt} />
                  </p>
                  {agent.lastExcerpt && (
                    <p className='break-words text-app'>{agent.lastExcerpt}</p>
                  )}
                  {agent.lastThread && <ThreadLink thread={agent.lastThread} />}
                </>
              )}
            </div>
            {composer && (composing || (replyOpen && replyTo)) && (
              <AgentRoomComposer
                key={composing ? 'new' : event?.id}
                action={composer.action}
                maxChars={composer.maxChars}
                agents={composing ? composer.agents : replyTo ? [replyTo] : []}
                initialAgentId={composing ? undefined : replyTo?.id}
              />
            )}
          </section>
        )}
      </div>
    </div>
  );
}

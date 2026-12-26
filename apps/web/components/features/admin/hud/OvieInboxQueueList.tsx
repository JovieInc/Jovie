'use client';
// @coverage-via apps/web/components/features/admin/hud/OvieInbox.workspace.test.tsx

import { type KeyboardEvent, useRef } from 'react';
import { ShellListRowButton } from '@/components/organisms/table';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { formatCompactAge, inboxRowPreview } from '@/lib/ovie/inbox-row';

const SOURCE_LABEL: Readonly<Record<string, string>> = {
  linear: 'Linear',
  summer: 'Summer',
  design: 'Design',
  visual: 'Visual QA',
  certification: 'Certification',
};

/** The left pane: every open case, one two-line row each. */
export function OvieInboxQueueList({
  cases,
  selectedId,
  now,
  onSelect,
  onOpen,
}: {
  readonly cases: readonly OvieInboxCase[];
  readonly selectedId?: string;
  readonly now: number;
  /** Arrow keys: read the next case while focus stays in the list. */
  readonly onSelect: (id: string) => void;
  /** Click or Enter: read the case, opening the document on narrow screens. */
  readonly onOpen: (id: string) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    const step =
      event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    const rows = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []),
    ];
    const next = rows.indexOf(event.currentTarget) + step;
    const target = rows[next];
    const entry = cases[next];
    if (!target || !entry) return;
    event.preventDefault();
    target.focus();
    onSelect(entry.id);
  }
  return (
    <ul ref={listRef} aria-label='Open Cases'>
      {cases.map(entry => {
        const selected = entry.id === selectedId;
        const preview = inboxRowPreview(entry);
        return (
          <li key={entry.id}>
            <ShellListRowButton
              isSelected={selected}
              aria-label={entry.title}
              aria-current={selected ? 'true' : undefined}
              className='flex w-full flex-col gap-0.5 px-3 py-2 text-left'
              onKeyDown={onKeyDown}
              onClick={() => onOpen(entry.id)}
            >
              <span className='flex w-full min-w-0 items-baseline gap-2'>
                <span className='min-w-0 flex-1 truncate text-app font-medium text-primary-token'>
                  {entry.title}
                </span>
                <time
                  dateTime={entry.createdAt}
                  className='shrink-0 text-xs tabular-nums text-tertiary-token'
                >
                  {formatCompactAge(entry.createdAt, now)}
                </time>
              </span>
              <span className='block w-full truncate text-xs text-tertiary-token'>
                {SOURCE_LABEL[entry.source.system] ?? entry.source.system}
                {preview ? ` · ${preview}` : ''}
              </span>
            </ShellListRowButton>
          </li>
        );
      })}
    </ul>
  );
}

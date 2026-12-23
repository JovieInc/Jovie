'use client';

import { PlainButton } from '@jovie/ui';
import { type ReactNode, useId } from 'react';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import { ShellListRowButton } from '@/components/organisms/table';
import {
  formatTaskDay,
  type OlderReleaseTaskGroup,
  type TaskSections,
  YOURS_VISIBLE_LIMIT,
} from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { cn } from '@/lib/utils';
import { TaskLineRow, type TaskLineRowVariant } from './TaskListRow';

export interface TaskSectionedListProps {
  readonly sections: TaskSections;
  readonly selectedTaskId: string | null;
  readonly onOpenTask: (task: TaskView) => void;
  readonly renderActions?: (task: TaskView) => ReactNode;
  readonly showAllYours: boolean;
  readonly onShowAllYours: () => void;
  readonly openReleaseIds: ReadonlySet<string>;
  readonly onToggleRelease: (releaseId: string) => void;
  readonly showDone: boolean;
  readonly onToggleDone: () => void;
  /** Reference time for relative days; defaults to render time. */
  readonly now?: Date;
  readonly className?: string;
}

const SECTION_HEADING_CLASSNAME = 'px-2 pb-1 text-xs text-tertiary-token';
const QUIET_LINE_CLASSNAME =
  'relative inline-flex h-8 items-center rounded-md px-2 text-xs text-tertiary-token transition-colors duration-subtle ease-subtle before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55';

function variantForTask(task: TaskView): TaskLineRowVariant {
  if (task.status === 'done' || task.status === 'cancelled') return 'done';
  return task.assigneeKind === 'jovie' ? 'jovie' : 'yours';
}

function TaskRows({
  tasks,
  variant,
  selectedTaskId,
  onOpenTask,
  renderActions,
  now,
}: Readonly<{
  tasks: readonly TaskView[];
  variant?: TaskLineRowVariant;
  selectedTaskId: string | null;
  onOpenTask: (task: TaskView) => void;
  renderActions?: (task: TaskView) => ReactNode;
  now?: Date;
}>) {
  return (
    <ul className='flex flex-col'>
      {tasks.map(task => (
        <li key={task.id}>
          <TaskLineRow
            task={task}
            variant={variant ?? variantForTask(task)}
            onOpen={onOpenTask}
            isSelected={task.id === selectedTaskId}
            actionSlot={renderActions?.(task)}
            now={now}
          />
        </li>
      ))}
    </ul>
  );
}

function TaskSection({
  title,
  children,
  testId,
}: Readonly<{ title: string; children: ReactNode; testId: string }>) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} data-testid={testId}>
      <h2 id={headingId} className={SECTION_HEADING_CLASSNAME}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function OlderReleaseLine({
  group,
  isOpen,
  onToggle,
  selectedTaskId,
  onOpenTask,
  renderActions,
  now,
}: Readonly<{
  group: OlderReleaseTaskGroup;
  isOpen: boolean;
  onToggle: (releaseId: string) => void;
  selectedTaskId: string | null;
  onOpenTask: (task: TaskView) => void;
  renderActions?: (task: TaskView) => ReactNode;
  now?: Date;
}>) {
  const panelId = useId();
  const releaseDay = formatTaskDay(group.releaseDate, now);

  return (
    <li>
      <ShellListRowButton
        onClick={() => onToggle(group.releaseId)}
        aria-expanded={isOpen}
        aria-controls={panelId}
        data-testid={`task-older-release-${group.releaseId}`}
        className='flex h-9 w-full items-center gap-3 px-2 text-left text-app'
      >
        <ReleaseArtworkThumb
          src={group.releaseArtworkUrl}
          alt={group.releaseTitle}
          size={20}
          fallbackIconClass='h-3 w-3'
        />
        <span className='flex min-w-0 flex-1 items-baseline gap-2.5'>
          <span className='min-w-0 truncate text-primary-token'>
            {group.releaseTitle}
          </span>
          {releaseDay ? (
            <span className='shrink-0 truncate text-tertiary-token'>
              {releaseDay}
            </span>
          ) : null}
        </span>
        <span className='shrink-0 tabular-nums text-secondary-token'>
          {group.tasks.length} left
        </span>
      </ShellListRowButton>
      {isOpen ? (
        <div id={panelId} className='pl-6'>
          <TaskRows
            tasks={group.tasks}
            selectedTaskId={selectedTaskId}
            onOpenTask={onOpenTask}
            renderActions={renderActions}
            now={now}
          />
        </div>
      ) : null}
    </li>
  );
}

/**
 * The Tasks list: what needs the artist, what Jovie has in hand, old
 * releases folded one line each, and closed work as one quiet line.
 */
export function TaskSectionedList({
  sections,
  selectedTaskId,
  onOpenTask,
  renderActions,
  showAllYours,
  onShowAllYours,
  openReleaseIds,
  onToggleRelease,
  showDone,
  onToggleDone,
  now,
  className,
}: Readonly<TaskSectionedListProps>) {
  const doneListId = useId();
  const visibleYours = showAllYours
    ? sections.yours
    : sections.yours.slice(0, YOURS_VISIBLE_LIMIT);
  const hiddenYoursCount = sections.yours.length - visibleYours.length;
  const rowProps = { selectedTaskId, onOpenTask, renderActions, now };

  return (
    <div
      className={cn('flex flex-col gap-6', className)}
      data-testid='task-sectioned-list'
    >
      {sections.yours.length > 0 ? (
        <TaskSection
          title={`Yours, ${sections.yours.length}`}
          testId='task-section-yours'
        >
          <TaskRows tasks={visibleYours} variant='yours' {...rowProps} />
          {hiddenYoursCount > 0 ? (
            <PlainButton
              type='button'
              onClick={onShowAllYours}
              className={QUIET_LINE_CLASSNAME}
            >
              Show all {sections.yours.length}
            </PlainButton>
          ) : null}
        </TaskSection>
      ) : null}

      {sections.jovie.length > 0 ? (
        <TaskSection
          title={`Jovie is doing, ${sections.jovie.length}`}
          testId='task-section-jovie'
        >
          <TaskRows tasks={sections.jovie} variant='jovie' {...rowProps} />
        </TaskSection>
      ) : null}

      {sections.olderReleases.length > 0 ? (
        <TaskSection
          title='Older releases, tidy when you like'
          testId='task-section-older-releases'
        >
          <ul className='flex flex-col'>
            {sections.olderReleases.map(group => (
              <OlderReleaseLine
                key={group.releaseId}
                group={group}
                isOpen={openReleaseIds.has(group.releaseId)}
                onToggle={onToggleRelease}
                {...rowProps}
              />
            ))}
          </ul>
        </TaskSection>
      ) : null}

      {sections.done.length > 0 ? (
        <div data-testid='task-section-done'>
          <PlainButton
            type='button'
            onClick={onToggleDone}
            aria-expanded={showDone}
            aria-controls={doneListId}
            className={QUIET_LINE_CLASSNAME}
          >
            {sections.done.length} done
          </PlainButton>
          {showDone ? (
            <div id={doneListId}>
              <TaskRows tasks={sections.done} variant='done' {...rowProps} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

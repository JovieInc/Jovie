'use client';

import { Button } from '@jovie/ui';
import { type ReactNode, useContext, useId } from 'react';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import {
  type ContextMenuItemType,
  ShellListRowButton,
  TableContextMenu,
} from '@/components/organisms/table';
import {
  formatReleaseDay,
  type OlderReleaseTaskGroup,
  type TaskSections,
  YOURS_VISIBLE_LIMIT,
} from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { cn } from '@/lib/utils';
import {
  TaskLineDensityContext,
  TaskLineRow,
  type TaskLineRowVariant,
  taskLineHeightClass,
} from './TaskListRow';

export interface TaskSectionedListProps {
  readonly sections: TaskSections;
  readonly selectedTaskId: string | null;
  readonly onOpenTask: (task: TaskView) => void;
  readonly getMenuItems?: (task: TaskView) => ContextMenuItemType[];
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

const SECTION_HEADING_CLASSNAME =
  'sticky top-0 z-10 flex items-center bg-(--app-shell-content-surface) px-2 text-xs text-tertiary-token';

function variantForTask(task: TaskView): TaskLineRowVariant {
  if (task.status === 'done' || task.status === 'cancelled') return 'done';
  return task.assigneeKind === 'jovie' ? 'jovie' : 'yours';
}

function TaskRows({
  tasks,
  variant,
  selectedTaskId,
  onOpenTask,
  getMenuItems,
  renderActions,
  now,
}: Readonly<{
  tasks: readonly TaskView[];
  variant?: TaskLineRowVariant;
  selectedTaskId: string | null;
  onOpenTask: (task: TaskView) => void;
  getMenuItems?: (task: TaskView) => ContextMenuItemType[];
  renderActions?: (task: TaskView) => ReactNode;
  now?: Date;
}>) {
  return (
    <ul className='flex flex-col'>
      {tasks.map(task => (
        <TableContextMenu key={task.id} items={getMenuItems?.(task)}>
          <li tabIndex={-1}>
            <TaskLineRow
              task={task}
              variant={variant ?? variantForTask(task)}
              onOpen={onOpenTask}
              isSelected={task.id === selectedTaskId}
              actionSlot={renderActions?.(task)}
              now={now}
            />
          </li>
        </TableContextMenu>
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
  const density = useContext(TaskLineDensityContext);
  return (
    <section aria-labelledby={headingId} data-testid={testId}>
      <h2
        id={headingId}
        className={cn(
          SECTION_HEADING_CLASSNAME,
          density === 'index' ? taskLineHeightClass(density) : 'py-1.5'
        )}
      >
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
  getMenuItems,
  renderActions,
  now,
}: Readonly<{
  group: OlderReleaseTaskGroup;
  isOpen: boolean;
  onToggle: (releaseId: string) => void;
  selectedTaskId: string | null;
  onOpenTask: (task: TaskView) => void;
  getMenuItems?: (task: TaskView) => ContextMenuItemType[];
  renderActions?: (task: TaskView) => ReactNode;
  now?: Date;
}>) {
  const panelId = useId();
  const density = useContext(TaskLineDensityContext);
  const isNarrow = density !== 'full';
  const releaseDay = isNarrow ? null : formatReleaseDay(group.releaseDate);

  return (
    <li>
      <ShellListRowButton
        onClick={() => onToggle(group.releaseId)}
        aria-expanded={isOpen}
        aria-controls={panelId}
        data-testid={`task-older-release-${group.releaseId}`}
        className={cn(
          'flex w-full items-center gap-3 px-2 text-left text-app',
          taskLineHeightClass(density)
        )}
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
        {isNarrow ? null : <span aria-hidden='true' className='w-6 shrink-0' />}
      </ShellListRowButton>
      {isOpen ? (
        <div id={panelId} className='pl-6'>
          <TaskRows
            tasks={group.tasks}
            selectedTaskId={selectedTaskId}
            onOpenTask={onOpenTask}
            getMenuItems={getMenuItems}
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
  getMenuItems,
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
  const rowProps = {
    selectedTaskId,
    onOpenTask,
    getMenuItems,
    renderActions,
    now,
  };
  const density = useContext(TaskLineDensityContext);

  return (
    <div
      className={cn(
        'flex flex-col',
        density === 'index' ? 'gap-(--app-shell-sidebar-row-height)' : 'gap-6',
        className
      )}
      data-testid='task-sectioned-list'
    >
      {sections.yours.length > 0 ? (
        <TaskSection
          title={`Yours, ${sections.yours.length}`}
          testId='task-section-yours'
        >
          <TaskRows tasks={visibleYours} variant='yours' {...rowProps} />
          {hiddenYoursCount > 0 ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={onShowAllYours}
            >
              Show All {sections.yours.length}
            </Button>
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
          title='Older work, tidy when you like'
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
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={onToggleDone}
            aria-expanded={showDone}
            aria-controls={doneListId}
          >
            {sections.done.length} Done
          </Button>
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

/**
 * The same list inside the shell sidebar beside the global icons (JOV-17988):
 * title-only rows, and one quiet line when there is nothing to list or the
 * filter matches nothing.
 */
export function TaskSidebarIndexList({
  query,
  isLoading = false,
  ...listProps
}: Readonly<TaskSectionedListProps & { query: string; isLoading?: boolean }>) {
  const { sections } = listProps;
  const isEmpty =
    sections.yours.length +
      sections.jovie.length +
      sections.olderReleases.length +
      sections.done.length ===
    0;
  return (
    <div data-testid='tasks-contextual-index' className='pb-24'>
      <TaskLineDensityContext.Provider value='index'>
        {isLoading ? null : isEmpty ? (
          <p
            className='flex h-(--app-shell-sidebar-row-height) items-center truncate px-2 text-xs text-tertiary-token'
            role='status'
          >
            {query.trim()
              ? `No tasks match “${query.trim()}”`
              : 'No open tasks'}
          </p>
        ) : (
          <TaskSectionedList {...listProps} />
        )}
      </TaskLineDensityContext.Provider>
    </div>
  );
}

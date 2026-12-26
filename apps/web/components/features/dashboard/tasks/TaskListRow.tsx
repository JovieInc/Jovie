'use client';

import { PlainButton, UserAvatar } from '@jovie/ui';
import {
  Check,
  Circle,
  CircleCheck,
  CircleX,
  Layers,
  Sparkles,
  Tag,
} from 'lucide-react';
// @coverage-via apps/web/tests/unit/dashboard/TaskListRow.test.tsx
import Link from 'next/link';
import { createContext, memo, type ReactNode, useContext } from 'react';
import {
  ShellListRowButton,
  ShellListRowFrame,
  TaskProjectionListRow,
} from '@/components/organisms/table';
import { DueChip } from '@/components/shell/DueChip';
import { toDueIso } from '@/lib/tasks/task-due-date';
import {
  describeJovieProgress,
  formatTaskDay,
  formatTaskWhen,
  isTaskClosed,
} from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { getAccentCssVars } from '@/lib/ui/accent-palette';
import {
  canFinish,
  type TaskCompletion,
  useCompletionFocus,
} from './useTaskCompletion';
import './task-completion.css';
import { cn } from '@/lib/utils';
import {
  getTaskAssigneeVisual,
  getTaskCategoryLabel,
  getTaskPriorityVisual,
  getTaskStageVisual,
  isTaskAgentWorking,
  TASK_STATUS_LABEL_CLASSNAME,
} from './task-presentation';

interface TaskListRowProps {
  readonly task: TaskView;
  readonly artistName?: string | null;
  readonly onOpenRelease: (task: TaskView) => void;
  readonly actionSlot?: ReactNode;
  readonly isSelected?: boolean;
  /** Hide when the assignee subview already scopes the list. */
  readonly showAssignee?: boolean;
  /** Hide when the detail pane already shows the task title. */
  readonly hideTitle?: boolean;
  /** Hide when the detail pane already shows the due state. */
  readonly hideDue?: boolean;
  /** Replaces the default `J-{taskNumber}` label, e.g. a Linear `JOV-123`. */
  readonly identifierLabel?: string;
}

function TaskStageGlyph({ task }: Readonly<{ task: TaskView }>) {
  const stage = getTaskStageVisual(task.status, task.agentStatus);
  const accent = getAccentCssVars(stage.accent);
  const StageIcon = stage.icon;

  return (
    <div
      className='flex h-5 w-5 shrink-0 items-center justify-center'
      style={{ color: accent.solid }}
      title={`Progress ${stage.label}`}
    >
      <StageIcon
        className={cn('h-3.5 w-3.5', task.status === 'done' && 'fill-current')}
      />
    </div>
  );
}

export function PriorityBars({
  bars,
  accentColor,
}: Readonly<{ bars: number; accentColor: string }>) {
  return (
    <span className='inline-flex items-end gap-px' aria-hidden='true'>
      {[1, 2, 3, 4].map(i => (
        <span
          key={i}
          className='w-1 rounded-xs'
          style={{
            height: `${6 + i * 2}px`,
            backgroundColor: accentColor,
            opacity: i <= bars ? 1 : 0.15,
          }}
        />
      ))}
    </span>
  );
}

function TaskPriorityInline({
  task,
}: Readonly<{
  task: TaskView;
}>) {
  const meta = getTaskPriorityVisual(task.priority);

  const accent = getAccentCssVars(meta.accent);

  return (
    <span className='inline-flex min-w-0 max-w-full items-center gap-1 text-tertiary-token'>
      <PriorityBars bars={meta.bars} accentColor={accent.solid} />
      <span className='truncate'>{meta.label}</span>
    </span>
  );
}

function TaskAssigneeInline({
  task,
  artistName,
}: Readonly<{
  task: TaskView;
  artistName?: string | null;
}>) {
  const meta = getTaskAssigneeVisual(task.assigneeKind, artistName);
  const accent = getAccentCssVars(meta.accent);

  return (
    <span
      className='inline-flex min-w-0 max-w-full items-center gap-1.5 text-secondary-token'
      title={`Assignee ${meta.label}`}
    >
      <span
        aria-hidden='true'
        className='inline-flex rounded-full'
        style={{
          boxShadow: `0 0 0 1px color-mix(in oklab, ${accent.solid} 18%, transparent)`,
        }}
      >
        <UserAvatar name={meta.avatarName} size='xs' />
      </span>
      <span className='truncate'>{meta.label}</span>
    </span>
  );
}

function TaskCategoryInline({ label }: Readonly<{ label: string }>) {
  return (
    <span
      className='inline-flex min-w-0 max-w-full items-center gap-1 text-tertiary-token'
      title={`Category ${label}`}
    >
      <Tag className='h-3 w-3 shrink-0' aria-hidden='true' />
      <span className='truncate'>{label}</span>
    </span>
  );
}

function TaskAgentWorkingGlyph() {
  return (
    <span
      className='inline-flex h-4 w-4 shrink-0 items-center justify-center text-accent-blue'
      title='Jovie is working on this'
    >
      <span className='relative inline-grid h-3 w-3 place-items-center'>
        <span
          aria-hidden='true'
          className='absolute inset-0 rounded-full bg-accent-blue-subtle anim-calm-halo'
        />
        <Sparkles className='relative h-3 w-3' strokeWidth={2.25} />
      </span>
      <span className='sr-only'>Jovie working</span>
    </span>
  );
}

export const TaskListRow = memo(function TaskListRow({
  task,
  artistName,
  onOpenRelease,
  actionSlot,
  isSelected = false,
  showAssignee = true,
  hideTitle = false,
  hideDue = false,
  identifierLabel,
}: Readonly<TaskListRowProps>) {
  const stage = getTaskStageVisual(task.status, task.agentStatus);
  const isDone = task.status === 'done';
  const isCancelled = task.status === 'cancelled';
  const isMuted = isDone || isCancelled;
  const categoryLabel = getTaskCategoryLabel(task.category);
  const dueIso = hideDue ? null : toDueIso(task.dueAt);
  const agentWorking = isTaskAgentWorking(
    task.assigneeKind,
    task.status,
    task.agentStatus
  );
  let rowOpacity: 'quiet' | 'muted' | 'full' = 'full';
  if (isCancelled) rowOpacity = 'quiet';
  else if (isDone) rowOpacity = 'muted';

  return (
    <TaskProjectionListRow
      testId={`task-list-row-${task.id}`}
      isSelected={isSelected}
      opacity={rowOpacity}
      leading={<TaskStageGlyph task={task} />}
      title={hideTitle ? undefined : task.title}
      titleAfter={agentWorking ? <TaskAgentWorkingGlyph /> : null}
      titleClassName={cn(
        isDone && 'text-secondary-token',
        isCancelled && 'text-tertiary-token'
      )}
      metadata={
        <div
          data-testid={`task-list-row-meta-${task.id}`}
          className={cn(
            'flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0 overflow-hidden text-3xs leading-4 text-secondary-token',
            !hideTitle && 'mt-px'
          )}
        >
          {dueIso ? <DueChip dueIso={dueIso} muted={isMuted} /> : null}
          <span
            className={cn(
              'shrink-0 truncate text-tertiary-token',
              TASK_STATUS_LABEL_CLASSNAME
            )}
          >
            {stage.label}
          </span>
          <span className='shrink-0 truncate font-semibold text-tertiary-token'>
            {identifierLabel ?? `J-${task.taskNumber}`}
          </span>
          {categoryLabel ? (
            <div className='min-w-0 max-w-full overflow-hidden text-left'>
              <TaskCategoryInline label={categoryLabel} />
            </div>
          ) : null}
          <div className='min-w-0 max-w-full overflow-hidden text-left'>
            <TaskPriorityInline task={task} />
          </div>
          {showAssignee ? (
            <div className='min-w-0 max-w-full overflow-hidden text-left'>
              <TaskAssigneeInline task={task} artistName={artistName} />
            </div>
          ) : null}
          {task.releaseTitle ? (
            <PlainButton
              type='button'
              onClick={event => {
                event.stopPropagation();
                onOpenRelease(task);
              }}
              className='inline-flex min-w-0 max-w-full items-center gap-1 text-secondary-token transition-colors duration-subtle ease-subtle hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-base focus-visible:text-primary-token'
              title={task.releaseTitle}
            >
              <Layers className='h-3 w-3 shrink-0 text-tertiary-token' />
              <span className='min-w-0 truncate'>{task.releaseTitle}</span>
            </PlainButton>
          ) : null}
        </div>
      }
      actionSlot={actionSlot}
    />
  );
});

export type TaskLineRowVariant = 'yours' | 'jovie' | 'done';

/**
 * Narrow: the list sits beside an open task, so rows drop what it belongs to.
 * Index: the list sits in the sidebar beside the global icons, so rows keep
 * only the title.
 */
export const TaskLineDensityContext = createContext<
  'full' | 'narrow' | 'index'
>('full');

/**
 * In the sidebar index every line takes the global icons' row pitch, so rows
 * and icons share centre lines (JOV-17988).
 */
export function taskLineHeightClass(
  density: 'full' | 'narrow' | 'index'
): string {
  return density === 'index' ? 'h-(--app-shell-sidebar-row-height)' : 'h-9';
}

interface TaskLineRowProps {
  readonly task: TaskView;
  readonly completion?: TaskCompletion;
  readonly homeHref?: string;
  readonly homeDetail?: string;
  readonly variant: TaskLineRowVariant;
  readonly onOpen: (task: TaskView) => void;
  readonly isSelected?: boolean;
  readonly actionSlot?: ReactNode;
  /** Reference time for "Today" / "Tomorrow"; defaults to render time. */
  readonly now?: Date;
}

function TaskLineLeading({
  task,
  variant,
}: Readonly<{ task: TaskView; variant: TaskLineRowVariant }>) {
  if (variant === 'jovie') {
    return (
      <span
        aria-hidden='true'
        className='flex h-4 w-4 shrink-0 items-center justify-center'
      >
        <span className='h-1.5 w-1.5 rounded-full bg-accent-blue' />
      </span>
    );
  }

  const Icon =
    task.status === 'done'
      ? CircleCheck
      : task.status === 'cancelled'
        ? CircleX
        : Circle;

  return (
    <Icon
      aria-hidden='true'
      className='h-4 w-4 shrink-0 text-tertiary-token'
      strokeWidth={1.75}
    />
  );
}

function getTaskLineContext(task: TaskView): string | null {
  return task.releaseTitle ?? getTaskCategoryLabel(task.category);
}

function getTaskLineWhen(
  task: TaskView,
  variant: TaskLineRowVariant,
  now: Date | undefined
): string | null {
  if (variant === 'jovie') return describeJovieProgress(task, now);
  if (variant === 'done' || isTaskClosed(task)) {
    return formatTaskDay(task.completedAt ?? task.updatedAt);
  }
  return formatTaskWhen(task.dueAt, now);
}

/**
 * One line, one height: circle, title, what it belongs to, when. Priority,
 * status and numbers live in the task panel, not the row.
 */
export const TaskLineRow = memo(function TaskLineRow({
  task,
  variant,
  onOpen,
  isSelected = false,
  actionSlot,
  completion,
  homeHref,
  homeDetail,
  now,
}: Readonly<TaskLineRowProps>) {
  const density = useContext(TaskLineDensityContext);
  const isNarrow = density !== 'full';
  const context = getTaskLineContext(task);
  const when = getTaskLineWhen(task, variant, now);
  const pending = completion?.pending.get(task.id);
  const muted = variant === 'done' || Boolean(pending);
  const interactive = completion && canFinish(task);
  const { anchor, hoveredRef, focusedRef } = useCompletionFocus(pending);
  const openClass = cn(
    'flex h-full min-w-0 flex-1 items-center gap-3 rounded-md px-2 text-left text-app focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55',
    interactive && 'pl-0'
  );
  const content = (
    <>
      {!interactive && <TaskLineLeading task={task} variant={variant} />}
      <span className='flex min-w-0 flex-1 items-baseline gap-2.5'>
        <span
          className={cn(
            'min-w-0 truncate',
            muted ? 'text-secondary-token' : 'text-primary-token'
          )}
          title={task.title}
        >
          {task.title}
        </span>
        {!pending && !homeHref && context && !isNarrow ? (
          <span className='hidden min-w-0 max-w-2/5 shrink truncate text-tertiary-token sm:inline'>
            {context}
          </span>
        ) : null}
      </span>
      {!pending && (homeHref ? homeDetail : when) && density !== 'index' ? (
        <span className='shrink-0 whitespace-nowrap tabular-nums text-secondary-token'>
          {homeHref ? homeDetail : when}
        </span>
      ) : null}
    </>
  );
  return (
    <ShellListRowFrame
      data-testid={`task-line-row-${task.id}`}
      data-completion={pending?.phase}
      onPointerEnter={event => {
        if (event.pointerType !== 'touch') {
          hoveredRef.current = true;
          pending?.pause(true);
        }
      }}
      onPointerLeave={() => {
        hoveredRef.current = false;
        pending?.pause(focusedRef.current);
      }}
      onFocus={() => {
        focusedRef.current = true;
        pending?.pause(true);
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          focusedRef.current = false;
          pending?.pause(hoveredRef.current);
        }
      }}
      isSelected={isSelected}
      className={cn(
        'task-line group group/row flex items-center gap-1 pr-1',
        taskLineHeightClass(density)
      )}
    >
      {homeHref ? (
        <Link className={openClass} href={homeHref}>
          {content}
        </Link>
      ) : (
        <ShellListRowButton
          interaction='none'
          onClick={() => onOpen(task)}
          aria-current={isSelected ? 'true' : undefined}
          className={openClass}
        >
          {content}
        </ShellListRowButton>
      )}
      {interactive &&
        (pending ? (
          <Check
            aria-hidden
            className='task-check order-first mx-2 size-4 shrink-0 text-primary-token'
          />
        ) : (
          <PlainButton
            type='button'
            aria-label={`Mark Done: ${task.title}`}
            className='focus-ring-themed order-first grid h-full w-8 shrink-0 place-items-center rounded-md'
            onClick={() => completion.finish(task)}
          >
            <TaskLineLeading task={task} variant='yours' />
          </PlainButton>
        ))}
      <span
        ref={anchor}
        aria-live='polite'
        role={pending?.phase === 'available' ? 'status' : undefined}
        className='sr-only'
      >
        {pending?.phase === 'available' ? 'Done. Undo available' : ''}
      </span>
      {pending ? (
        <PlainButton
          data-task-undo=''
          type='button'
          className='focus-ring-themed h-full shrink-0 rounded-md px-2 text-app text-primary-token'
          disabled={pending.phase !== 'available'}
          onClick={event => {
            const row = event.currentTarget.closest('.task-line');
            row
              ?.querySelector<HTMLElement>('a,button')
              ?.focus({ preventScroll: true });
            pending.undo();
          }}
        >
          Undo
        </PlainButton>
      ) : actionSlot ? (
        <span className='flex shrink-0 items-center'>{actionSlot}</span>
      ) : null}
    </ShellListRowFrame>
  );
});

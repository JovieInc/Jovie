'use client';

// @coverage-via apps/web/tests/unit/dashboard/TaskListRow.test.tsx
import { PlainButton, StatusGlyph, UserAvatar } from '@jovie/ui';
import { ProgressAggregateGlyph } from '@jovie/ui/atoms/progress-aggregate-glyph';
import { Layers, Tag } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { TaskProjectionListRow } from '@/components/organisms/table';
import { DueChip } from '@/components/shell/DueChip';
import { toDueIso } from '@/lib/tasks/task-due-date';
import type { TaskView } from '@/lib/tasks/types';
import { getAccentCssVars } from '@/lib/ui/accent-palette';
import { cn } from '@/lib/utils';
import {
  getTaskAssigneeVisual,
  getTaskCategoryLabel,
  getTaskChildProgress,
  getTaskPriorityVisual,
  getTaskStageVisual,
  isTaskAgentWorking,
  resolveTaskStatusGlyphState,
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

function TaskRowProgressLeading({ task }: Readonly<{ task: TaskView }>) {
  const stage = getTaskStageVisual(task.status, task.agentStatus);
  const childProgress = getTaskChildProgress(task);

  if (childProgress) {
    return (
      <ProgressAggregateGlyph
        completed={childProgress.completed}
        total={childProgress.total}
        size='sm'
        className='shrink-0'
      />
    );
  }

  return (
    <StatusGlyph
      state={resolveTaskStatusGlyphState(task.status, task.agentStatus)}
      size='sm'
      tooltipLabel={stage.label}
      className='shrink-0'
    />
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
    <StatusGlyph
      state='working'
      size='sm'
      tooltipLabel='Jovie is working on this'
      className='shrink-0'
    />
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
      leading={<TaskRowProgressLeading task={task} />}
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

'use client';

import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { PlainButton } from '@jovie/ui';
import { Layers, Plus } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { ReleaseDueBadge } from '@/components/molecules/ReleaseDueBadge';
import { type ContextMenuItemType } from '@/components/organisms/table';
import {
  getTaskBoardColumnDroppableId,
  resolveTaskBoardMoveInput,
} from '@/lib/tasks/task-board';
import type {
  MoveTaskInput,
  TaskBoardColumnResult,
  TaskBoardResult,
  TaskStatus,
  TaskView,
} from '@/lib/tasks/types';
import { getAccentCssVars } from '@/lib/ui/accent-palette';
import { cn } from '@/lib/utils';
import { PriorityBars, TaskAvatar } from './TaskListRow';
import { TaskRowActionMenu } from './TaskRowActionMenu';
import {
  getTaskAssigneeVisual,
  getTaskPriorityVisual,
  getTaskStageVisual,
  getTaskStatusVisual,
  TASK_STATUS_LABEL_CLASSNAME,
} from './task-presentation';

interface TaskBoardProps {
  readonly board: TaskBoardResult | undefined;
  readonly visibleStatuses: ReadonlyArray<TaskStatus>;
  readonly isLoading: boolean;
  readonly artistName?: string | null;
  readonly selectedTaskId: string | null;
  readonly compactColumnLabels?: boolean;
  readonly showAssigneeChip?: boolean;
  readonly onOpenTask: (task: TaskView) => void;
  readonly onCreateTask: () => void;
  readonly onMoveTask: (input: MoveTaskInput) => void;
  readonly getTaskContextMenuItems: (task: TaskView) => ContextMenuItemType[];
}

const TASK_AGENT_STATUS_LABELS: Partial<
  Record<TaskView['agentStatus'], string>
> = {
  queued: 'Queued',
  drafting: 'Drafting',
  awaiting_review: 'Awaiting Review',
  approved: 'Approved',
  failed: 'Failed',
};

function findBoardTask(
  columns: ReadonlyArray<TaskBoardColumnResult>,
  taskId: string
): TaskView | null {
  for (const column of columns) {
    const task = column.tasks.find(candidate => candidate.id === taskId);
    if (task) return task;
  }

  return null;
}

function useVisibleTaskBoardColumns({
  board,
  visibleStatuses,
}: Readonly<{
  board: TaskBoardResult | undefined;
  visibleStatuses: ReadonlyArray<TaskStatus>;
}>): TaskBoardColumnResult[] {
  return useMemo(
    () =>
      visibleStatuses.map(status => {
        const column = board?.columns.find(
          candidate => candidate.status === status
        );
        return (
          column ?? {
            status,
            tasks: [],
            totalCount: 0,
            nextCursor: null,
          }
        );
      }),
    [board?.columns, visibleStatuses]
  );
}

export function TaskBoard({
  board,
  visibleStatuses,
  isLoading,
  artistName,
  selectedTaskId,
  compactColumnLabels = false,
  showAssigneeChip = true,
  onOpenTask,
  onCreateTask,
  onMoveTask,
  getTaskContextMenuItems,
}: Readonly<TaskBoardProps>) {
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const columns = useVisibleTaskBoardColumns({ board, visibleStatuses });
  const activeTask = activeTaskId ? findBoardTask(columns, activeTaskId) : null;
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveTaskId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveTaskId(null);

    if (!event.over) {
      return;
    }

    const input = resolveTaskBoardMoveInput({
      activeTaskId: String(event.active.id),
      overId: String(event.over.id),
      columns,
    });

    if (input) {
      onMoveTask(input);
    }
  };

  const columnCount = Math.max(columns.length, 1);

  if (isLoading) {
    return <TaskBoardSkeleton columnCount={columnCount} />;
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveTaskId(null)}
    >
      <div
        className='grid h-full min-h-0 min-w-0 gap-3 overflow-hidden px-3 pb-3 pt-1.5'
        data-testid='tasks-board'
        style={{
          gridTemplateColumns: getTaskBoardGridTemplate(columnCount),
        }}
      >
        {columns.map(column => (
          <TaskBoardColumn
            key={column.status}
            column={column}
            artistName={artistName}
            selectedTaskId={selectedTaskId}
            compactColumnLabels={compactColumnLabels}
            showAssigneeChip={showAssigneeChip}
            onOpenTask={onOpenTask}
            onCreateTask={onCreateTask}
            getTaskContextMenuItems={getTaskContextMenuItems}
          />
        ))}
      </div>
      <DragOverlay>
        {activeTask ? (
          <TaskBoardCard
            task={activeTask}
            artistName={artistName}
            selected={false}
            showAssigneeChip={showAssigneeChip}
            draggingOverlay
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function TaskBoardColumn({
  column,
  artistName,
  selectedTaskId,
  compactColumnLabels,
  showAssigneeChip,
  onOpenTask,
  onCreateTask,
  getTaskContextMenuItems,
}: Readonly<{
  column: TaskBoardColumnResult;
  artistName?: string | null;
  selectedTaskId: string | null;
  compactColumnLabels: boolean;
  showAssigneeChip: boolean;
  onOpenTask: (task: TaskView) => void;
  onCreateTask: () => void;
  getTaskContextMenuItems: (task: TaskView) => ContextMenuItemType[];
}>) {
  const visual = getTaskStatusVisual(column.status);
  const accent = getAccentCssVars(visual.accent);
  const StatusIcon = visual.icon;
  const columnLabel =
    compactColumnLabels && column.status === 'in_progress'
      ? 'Active'
      : visual.label;
  const { setNodeRef, isOver } = useDroppable({
    id: getTaskBoardColumnDroppableId(column.status),
    data: { type: 'column', status: column.status },
  });

  return (
    <section
      ref={setNodeRef}
      aria-label={`${visual.label} tasks`}
      data-testid={`tasks-board-column-${column.status}`}
      className={cn(
        'flex h-full min-h-0 w-full min-w-0 flex-col rounded-xl border border-subtle bg-surface-0',
        isOver &&
          'border-[color-mix(in_oklab,var(--linear-border-focus)_70%,transparent)] bg-[color-mix(in_oklab,var(--linear-row-hover)_36%,var(--app-shell-content-surface))]'
      )}
    >
      <div className='sticky top-0 z-10 flex h-10 min-h-10 items-center justify-between gap-1 border-b border-subtle bg-surface-0 px-2'>
        <div className='flex min-w-0 items-center gap-1'>
          <StatusIcon
            className={cn(
              'h-3.5 w-3.5 shrink-0',
              visual.filled && 'fill-current'
            )}
            style={{ color: accent.solid }}
          />
          <h2
            className={cn(
              'min-w-0 truncate text-2xs font-semibold text-primary-token',
              TASK_STATUS_LABEL_CLASSNAME
            )}
          >
            <span className='sr-only'>{visual.label}</span>
            <span aria-hidden='true'>{columnLabel}</span>
          </h2>
          <span className='text-3xs tabular-nums text-tertiary-token'>
            {column.totalCount}
          </span>
        </div>
        <PlainButton
          type='button'
          onClick={onCreateTask}
          aria-label={`Create ${visual.label} task`}
          className='relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-tertiary-token transition-[background-color,color] before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""] hover:bg-[color-mix(in_oklab,var(--linear-row-hover)_64%,transparent)] hover:text-primary-token focus-visible:outline-none focus-visible:bg-[color-mix(in_oklab,var(--linear-row-hover)_70%,transparent)] focus-visible:text-primary-token sm:before:h-7 sm:before:w-7'
        >
          <Plus className='h-3.5 w-3.5' />
        </PlainButton>
      </div>

      <SortableContext
        items={column.tasks.map(task => task.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className='min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 py-2.5'>
          {column.tasks.length === 0 ? (
            <div className='flex min-h-28 items-center justify-center rounded-md border border-dashed border-subtle px-4 text-center text-2xs leading-relaxed text-tertiary-token'>
              Drop tasks here
            </div>
          ) : (
            column.tasks.map(task => (
              <SortableTaskBoardCard
                key={task.id}
                task={task}
                artistName={artistName}
                selected={task.id === selectedTaskId}
                showAssigneeChip={showAssigneeChip}
                onOpenTask={onOpenTask}
                getTaskContextMenuItems={getTaskContextMenuItems}
              />
            ))
          )}
          {column.nextCursor ? (
            <p className='px-1 pb-1 text-center text-3xs text-tertiary-token'>
              Showing {column.tasks.length} of {column.totalCount}
            </p>
          ) : null}
        </div>
      </SortableContext>
    </section>
  );
}

function SortableTaskBoardCard({
  task,
  artistName,
  selected,
  showAssigneeChip,
  onOpenTask,
  getTaskContextMenuItems,
}: Readonly<{
  task: TaskView;
  artistName?: string | null;
  selected: boolean;
  showAssigneeChip: boolean;
  onOpenTask: (task: TaskView) => void;
  getTaskContextMenuItems: (task: TaskView) => ContextMenuItemType[];
}>) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    data: { type: 'task', task },
  });

  return (
    <div
      ref={setNodeRef}
      data-selected={selected}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'group/muted group/task-board-card-shell relative',
        isDragging && 'opacity-45'
      )}
    >
      <PlainButton
        type='button'
        {...attributes}
        {...listeners}
        data-testid={`task-board-card-${task.id}`}
        onClick={() => onOpenTask(task)}
        className='block w-full cursor-grab text-left active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-base'
      >
        <TaskBoardCard
          task={task}
          artistName={artistName}
          selected={selected}
          showAssigneeChip={showAssigneeChip}
        />
      </PlainButton>
      <div className='absolute right-2 top-2'>
        <TaskRowActionMenu
          items={getTaskContextMenuItems(task)}
          selected={selected}
          visibility='hover'
        />
      </div>
    </div>
  );
}

const TaskBoardCard = memo(function TaskBoardCard({
  task,
  artistName,
  selected,
  showAssigneeChip = true,
  draggingOverlay = false,
}: Readonly<{
  task: TaskView;
  artistName?: string | null;
  selected: boolean;
  showAssigneeChip?: boolean;
  draggingOverlay?: boolean;
}>) {
  const stage = getTaskStageVisual(task.status, task.agentStatus);
  const stageAccent = getAccentCssVars(stage.accent);
  const priority = getTaskPriorityVisual(task.priority);
  const priorityAccent = getAccentCssVars(priority.accent);
  const assignee = getTaskAssigneeVisual(task.assigneeKind, artistName);
  const agentLabel = TASK_AGENT_STATUS_LABELS[task.agentStatus];
  const StageIcon = stage.icon;

  return (
    <div
      className={cn(
        'group/task-board-card min-h-[7.25rem] w-full rounded-xl border border-subtle bg-surface-1 px-3 py-2.5 text-left shadow-card transition-[background-color,border-color,box-shadow,opacity] duration-subtle ease-subtle',
        draggingOverlay ? 'cursor-grabbing' : 'cursor-grab',
        'hover:border-subtle hover:bg-surface-2 hover:shadow-card-elevated',
        'focus-visible:outline-none focus-visible:border-[color-mix(in_oklab,var(--linear-border-focus)_74%,transparent)] focus-visible:shadow-[inset_0_0_0_1px_var(--linear-border-focus)]',
        selected &&
          'border-[color-mix(in_oklab,var(--linear-border-focus)_70%,transparent)] bg-[color-mix(in_oklab,var(--linear-row-hover)_52%,var(--app-shell-content-surface))]',
        draggingOverlay && 'w-[19rem] shadow-[0_12px_36px_rgba(0,0,0,0.36)]'
      )}
    >
      <div className='flex items-start justify-between gap-2'>
        <div className='flex min-w-0 items-center gap-1.5 text-3xs font-semibold text-tertiary-token'>
          <StageIcon
            className={cn(
              'h-3.5 w-3.5 shrink-0',
              task.status === 'done' && 'fill-current'
            )}
            style={{ color: stageAccent.solid }}
          />
          <span className='shrink-0'>J-{task.taskNumber}</span>
        </div>
        <span className='h-7 w-7' aria-hidden='true' />
      </div>

      <p className='mt-1.5 line-clamp-2 text-app font-semibold leading-[17px] text-primary-token'>
        {task.title}
      </p>

      <div className='mt-2.5 flex min-h-5 min-w-0 items-center justify-between gap-2'>
        <div className='min-w-0 flex-1'>
          {task.releaseTitle ? (
            <span
              className='inline-flex max-w-full items-center gap-1 text-3xs text-tertiary-token'
              title={task.releaseTitle}
            >
              <Layers className='h-3 w-3 shrink-0' />
              <span className='truncate'>{task.releaseTitle}</span>
            </span>
          ) : null}
        </div>
        {task.dueAt ? (
          <ReleaseDueBadge
            dueDate={task.dueAt}
            dueDaysOffset={null}
            isCompleted={task.status === 'done' || task.status === 'cancelled'}
          />
        ) : null}
      </div>

      <div className='mt-2.5 flex min-w-0 flex-wrap items-center gap-1.5 text-3xs leading-none text-secondary-token'>
        <span className='inline-flex items-center gap-1 rounded-full border border-subtle px-1.5 py-0.5 text-tertiary-token'>
          <PriorityBars
            bars={priority.bars}
            accentColor={priorityAccent.solid}
          />
          <span>{priority.label}</span>
        </span>
        {showAssigneeChip ? (
          <span className='inline-flex min-w-0 items-center gap-1.5 rounded-full border border-subtle px-1.5 py-0.5 text-tertiary-token'>
            <TaskAvatar task={task} name={assignee.avatarName} />
            <span className='truncate'>{assignee.label}</span>
          </span>
        ) : null}
        {agentLabel ? (
          <span
            className={cn(
              'rounded-full border px-1.5 py-0.5 text-3xs font-semibold',
              task.agentStatus === 'failed'
                ? 'border-error/30 text-error'
                : 'border-subtle text-tertiary-token'
            )}
          >
            {agentLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
});

export function getTaskBoardGridTemplate(columnCount: number): string {
  return `repeat(${Math.max(columnCount, 1)}, minmax(0, 1fr))`;
}

function TaskBoardSkeleton({
  columnCount,
}: Readonly<{
  columnCount: number;
}>) {
  const skeletonColumnKeys = Array.from(
    { length: Math.max(columnCount, 1) },
    (_, index) => `skeleton-column-${index}`
  );

  return (
    <div
      className='grid h-full min-h-0 min-w-0 gap-3 overflow-hidden px-3 pb-3 pt-1.5'
      data-testid='tasks-board-skeleton'
      style={{ gridTemplateColumns: getTaskBoardGridTemplate(columnCount) }}
    >
      {skeletonColumnKeys.map(columnKey => (
        <div
          key={columnKey}
          className='flex h-full min-h-0 w-full min-w-0 flex-col rounded-xl border border-subtle bg-surface-0'
        >
          <div className='h-10 border-b border-subtle px-3 py-3'>
            <div className='h-3 w-24 rounded bg-surface-2' />
          </div>
          <div className='space-y-2 px-2.5 py-2.5'>
            {[0, 1, 2].map(card => (
              <div
                key={card}
                className='h-[7.25rem] animate-pulse rounded-xl border border-subtle bg-surface-1 p-3'
              >
                <div className='h-2.5 w-14 rounded bg-surface-2' />
                <div className='mt-3 h-3 w-11/12 rounded bg-surface-2' />
                <div className='mt-2 h-3 w-7/12 rounded bg-surface-2' />
                <div className='mt-4 h-2.5 w-20 rounded bg-surface-2' />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

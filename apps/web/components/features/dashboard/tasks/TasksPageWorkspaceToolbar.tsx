'use client';

import { Button, Input } from '@jovie/ui';
import { ArrowDown, ArrowUp, Plus, Settings2 } from 'lucide-react';
import {
  type ComponentProps,
  type Dispatch,
  type FormEvent,
  type RefObject,
  type SetStateAction,
} from 'react';
import { AppSegmentControl } from '@/components/atoms/AppSegmentControl';
import { TableFilterDropdown } from '@/components/molecules/filters';
import {
  PageToolbar,
  PageToolbarActionButton,
} from '@/components/organisms/table';
import { DisplayMenuDropdown } from '@/components/organisms/table/molecules/DisplayMenuDropdown';
import type { TaskAssigneeKind, TaskView } from '@/lib/tasks/types';
import { cn } from '@/lib/utils';

export type TaskSubviewId = 'all' | 'mine' | 'jovie';

export function getTaskSubviewForAssigneeFilter(
  assigneeFilter: TaskAssigneeKind | 'all'
): TaskSubviewId {
  if (assigneeFilter === 'human') {
    return 'mine';
  }

  if (assigneeFilter === 'jovie') {
    return 'jovie';
  }

  return 'all';
}

export function getAssigneeFilterForTaskSubview(
  subview: TaskSubviewId
): TaskAssigneeKind | 'all' {
  if (subview === 'mine') {
    return 'human';
  }

  if (subview === 'jovie') {
    return 'jovie';
  }

  return 'all';
}

export interface TaskSubviewOption {
  readonly id: TaskSubviewId;
  readonly label: string;
  readonly count: number;
}

export const TASK_CREATE_FORM_ID = 'task-workspace-create-form';

const TASK_DESKTOP_CONTROL_HIT_TARGET_CLASSNAME =
  'sm:before:h-7 sm:before:min-w-0';

const TASK_TOOLBAR_TEXT_BUTTON_CLASSNAME = cn(
  'h-7 px-2.5',
  TASK_DESKTOP_CONTROL_HIT_TARGET_CLASSNAME
);

const TASK_TOOLBAR_ICON_BUTTON_CLASSNAME = cn(
  'h-7 w-7 px-0',
  TASK_DESKTOP_CONTROL_HIT_TARGET_CLASSNAME,
  'sm:before:w-7'
);

function TaskSubviewTabs({
  subviews,
  activeSubview,
  onSubviewChange,
  taskCount,
  className,
}: Readonly<{
  subviews: ReadonlyArray<TaskSubviewOption>;
  activeSubview: TaskSubviewId;
  onSubviewChange: (subview: TaskSubviewId) => void;
  taskCount?: number;
  className?: string;
}>) {
  if (subviews.length === 0) {
    return (
      <div className={cn('flex h-full items-center', className)}>
        {typeof taskCount === 'number' ? (
          <span className='text-3xs font-semibold text-tertiary-token'>
            <span className='tabular-nums'>{taskCount}</span>
            {taskCount === 1 ? ' Task' : ' Tasks'}
          </span>
        ) : null}
      </div>
    );
  }

  const activeSubviewIsEmpty = subviews.some(
    subview => subview.id === activeSubview && subview.count === 0
  );

  return (
    <AppSegmentControl<TaskSubviewId>
      value={activeSubview}
      onValueChange={onSubviewChange}
      aria-label='Task Subviews'
      layout='hug'
      className={className}
      options={subviews.map(subview => ({
        value: subview.id,
        label: (
          <span className='inline-flex min-w-0 items-center gap-1.5'>
            <span>{subview.label}</span>
            {subview.id !== 'all' || !activeSubviewIsEmpty ? (
              <span className='text-3xs tabular-nums opacity-70'>
                {subview.count}
              </span>
            ) : null}
          </span>
        ),
      }))}
    />
  );
}

export type TasksPageWorkspaceToolbarProps = Readonly<{
  headerMode: 'default' | 'create';
  setHeaderMode: Dispatch<SetStateAction<'default' | 'create'>>;
  draftTitle: string;
  setDraftTitle: (value: string) => void;
  draftInputRef: RefObject<HTMLInputElement | null>;
  onCreateTask: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  createTaskPending: boolean;
  taskSubviewOptions: ReadonlyArray<TaskSubviewOption>;
  activeTaskSubview: TaskSubviewId;
  onTaskSubviewChange: (subview: TaskSubviewId) => void;
  isBoardMode: boolean;
  visibleBoardTaskCount: number;
  visibleTasks: ReadonlyArray<TaskView>;
  taskFilterCategories: ComponentProps<
    typeof TableFilterDropdown
  >['categories'];
  onClearFilters: () => void;
  viewMode: 'board' | 'list';
  onViewModeChange: (mode: 'board' | 'list') => void;
  showCancelledColumn: boolean;
  onShowCancelledColumnChange: (visible: boolean) => void;
  isDesktopTaskLayout: boolean;
  selectedTask: TaskView | null;
  onSelectPreviousTask: () => void;
  onSelectNextTask: () => void;
  canSelectPrevious: boolean;
  canSelectNext: boolean;
}>;

export function TasksPageWorkspaceToolbar({
  headerMode,
  setHeaderMode,
  draftTitle,
  setDraftTitle,
  draftInputRef,
  onCreateTask,
  createTaskPending,
  taskSubviewOptions,
  activeTaskSubview,
  onTaskSubviewChange,
  isBoardMode,
  visibleBoardTaskCount,
  visibleTasks,
  taskFilterCategories,
  onClearFilters,
  viewMode,
  onViewModeChange,
  showCancelledColumn,
  onShowCancelledColumnChange,
  isDesktopTaskLayout,
  selectedTask,
  onSelectPreviousTask,
  onSelectNextTask,
  canSelectPrevious,
  canSelectNext,
}: TasksPageWorkspaceToolbarProps) {
  if (headerMode === 'create') {
    return (
      <PageToolbar
        data-testid='tasks-workspace-subheader'
        start={
          <form
            id={TASK_CREATE_FORM_ID}
            onSubmit={onCreateTask}
            className='flex min-w-0 flex-1 items-center gap-2'
          >
            <Input
              ref={draftInputRef}
              value={draftTitle}
              onChange={event => setDraftTitle(event.target.value)}
              placeholder='Draft press release, update bio, pitch sync supervisor…'
              aria-label='New Task Name'
              className='h-7 max-w-lg min-w-0'
            />
          </form>
        }
        end={
          <>
            <Button
              type='submit'
              size='sm'
              form={TASK_CREATE_FORM_ID}
              disabled={createTaskPending || !draftTitle.trim()}
              className={TASK_TOOLBAR_TEXT_BUTTON_CLASSNAME}
            >
              Create
            </Button>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              onClick={() => {
                setDraftTitle('');
                setHeaderMode('default');
              }}
              className={TASK_TOOLBAR_TEXT_BUTTON_CLASSNAME}
            >
              Cancel
            </Button>
          </>
        }
        className='h-(--app-shell-header-height) min-h-(--app-shell-header-height) max-sm:px-4'
        startClassName='overflow-visible'
        endClassName='gap-0.5'
      />
    );
  }

  return (
    <PageToolbar
      data-testid='tasks-workspace-subheader'
      start={
        <TaskSubviewTabs
          subviews={taskSubviewOptions}
          activeSubview={activeTaskSubview}
          onSubviewChange={onTaskSubviewChange}
          taskCount={isBoardMode ? visibleBoardTaskCount : visibleTasks.length}
        />
      }
      end={
        <>
          <TableFilterDropdown
            categories={taskFilterCategories}
            onClearAll={onClearFilters}
            iconOnly
            align='end'
            shortcutHint='S'
            buttonClassName={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}
          />
          <Button
            type='button'
            size='sm'
            onClick={() => setHeaderMode('create')}
            className={TASK_TOOLBAR_TEXT_BUTTON_CLASSNAME}
          >
            <Plus className='h-3.5 w-3.5' aria-hidden='true' />
            New Task
          </Button>
          <DisplayMenuDropdown
            viewMode={viewMode}
            availableViewModes={['board', 'list']}
            onViewModeChange={onViewModeChange}
            availableColumns={[{ id: 'cancelled', label: 'Cancelled' }]}
            columnVisibility={{ cancelled: showCancelledColumn }}
            onColumnVisibilityChange={(columnId, visible) => {
              if (columnId === 'cancelled') {
                onShowCancelledColumnChange(visible);
              }
            }}
            trigger={
              <PageToolbarActionButton
                ariaLabel='Display Options'
                label='Display Options'
                tooltipLabel='Display'
                iconOnly
                icon={<Settings2 className='h-3.5 w-3.5' />}
                className={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}
              />
            }
          />
          {!isBoardMode && isDesktopTaskLayout && selectedTask ? (
            <div className='flex items-center gap-0.5'>
              <PageToolbarActionButton
                ariaLabel='Previous Task'
                label='Previous Task'
                onClick={onSelectPreviousTask}
                tooltipLabel='Previous Task'
                disabled={!canSelectPrevious}
                iconOnly
                icon={<ArrowUp className='h-3.5 w-3.5' />}
                className={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}
              />
              <PageToolbarActionButton
                ariaLabel='Next Task'
                label='Next Task'
                onClick={onSelectNextTask}
                tooltipLabel='Next Task'
                disabled={!canSelectNext}
                iconOnly
                icon={<ArrowDown className='h-3.5 w-3.5' />}
                className={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}
              />
            </div>
          ) : null}
        </>
      }
      className='h-(--app-shell-header-height) min-h-(--app-shell-header-height) max-sm:px-4'
      startClassName='overflow-visible'
      endClassName='gap-0.5'
    />
  );
}

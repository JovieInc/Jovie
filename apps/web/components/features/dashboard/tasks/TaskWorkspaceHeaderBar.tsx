'use client';

import { Button, Input } from '@jovie/ui';
import { ArrowDown, ArrowUp, Plus, Settings2 } from 'lucide-react';
import { type FormEvent, useEffect, useRef } from 'react';
import {
  TableFilterDropdown,
  type TableFilterDropdownCategory,
} from '@/components/molecules/filters';
import {
  PageToolbar,
  PageToolbarActionButton,
} from '@/components/organisms/table';
import {
  DisplayMenuDropdown,
  type ViewMode,
} from '@/components/organisms/table/molecules/DisplayMenuDropdown';
import { cn } from '@/lib/utils';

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

export interface TaskWorkspaceHeaderBarProps {
  readonly mode: 'default' | 'create';
  readonly draftTitle: string;
  /** Open tasks in view, shown quietly beside the page name. */
  readonly taskCount: number;
  readonly onDraftTitleChange: (value: string) => void;
  readonly onCancelCreate: () => void;
  readonly onSubmitCreate: (event: FormEvent<HTMLFormElement>) => void;
  readonly createPending: boolean;
  readonly filterCategories: ReadonlyArray<TableFilterDropdownCategory>;
  readonly onClearFilters: () => void;
  readonly onCreateTask: () => void;
  readonly viewMode: ViewMode;
  readonly onViewModeChange: (viewMode: ViewMode) => void;
  readonly showCancelledColumn: boolean;
  readonly onShowCancelledColumnChange: (showCancelledColumn: boolean) => void;
  readonly showTaskNavigation?: boolean;
  readonly canSelectPrevious?: boolean;
  readonly canSelectNext?: boolean;
  readonly onSelectPrevious?: () => void;
  readonly onSelectNext?: () => void;
}

export function TaskWorkspaceHeaderBar({
  mode,
  draftTitle,
  taskCount,
  onDraftTitleChange,
  onCancelCreate,
  onSubmitCreate,
  createPending,
  filterCategories,
  onClearFilters,
  onCreateTask,
  viewMode,
  onViewModeChange,
  showCancelledColumn,
  onShowCancelledColumnChange,
  showTaskNavigation = false,
  canSelectPrevious = false,
  canSelectNext = false,
  onSelectPrevious,
  onSelectNext,
}: Readonly<TaskWorkspaceHeaderBarProps>) {
  const createFormId = 'task-workspace-create-form';
  const draftInputRef = useRef<HTMLInputElement>(null);

  // Entering create mode is the explicit user action (New Task), so focus
  // moves to the draft field then, not on every mount.
  useEffect(() => {
    if (mode === 'create') draftInputRef.current?.focus();
  }, [mode]);

  const toolbarStart =
    mode === 'create' ? (
      <form
        id={createFormId}
        onSubmit={onSubmitCreate}
        className='flex min-w-0 flex-1 items-center gap-2'
      >
        <Input
          ref={draftInputRef}
          value={draftTitle}
          onChange={event => onDraftTitleChange(event.target.value)}
          placeholder='Draft press release, update bio, pitch sync supervisor...'
          aria-label='New Task Name'
          className='h-7 max-w-lg min-w-0'
        />
      </form>
    ) : (
      <TaskWorkspaceTitle taskCount={taskCount} />
    );

  const primaryAction = (
    <Button
      type={mode === 'create' ? 'submit' : 'button'}
      size='sm'
      form={mode === 'create' ? createFormId : undefined}
      disabled={mode === 'create' && (createPending || !draftTitle.trim())}
      onClick={mode === 'create' ? undefined : onCreateTask}
      className={TASK_TOOLBAR_TEXT_BUTTON_CLASSNAME}
    >
      {mode === 'default' ? (
        <Plus className='h-3.5 w-3.5' aria-hidden='true' />
      ) : null}
      {mode === 'create' ? 'Create' : 'New Task'}
    </Button>
  );

  const toolbarEnd =
    mode === 'create' ? (
      <>
        {primaryAction}
        <Button
          type='button'
          variant='secondary'
          size='sm'
          onClick={onCancelCreate}
          className={TASK_TOOLBAR_TEXT_BUTTON_CLASSNAME}
        >
          Cancel
        </Button>
      </>
    ) : (
      <>
        <TableFilterDropdown
          categories={filterCategories}
          onClearAll={onClearFilters}
          iconOnly
          align='end'
          shortcutHint='S'
          buttonClassName={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}
        />
        {primaryAction}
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
        {showTaskNavigation ? (
          <div className='flex items-center gap-0.5'>
            <PageToolbarActionButton
              ariaLabel='Previous Task'
              label='Previous Task'
              onClick={onSelectPrevious}
              tooltipLabel='Previous Task'
              disabled={!canSelectPrevious}
              iconOnly
              icon={<ArrowUp className='h-3.5 w-3.5' />}
              className={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}
            />
            <PageToolbarActionButton
              ariaLabel='Next Task'
              label='Next Task'
              onClick={onSelectNext}
              tooltipLabel='Next Task'
              disabled={!canSelectNext}
              iconOnly
              icon={<ArrowDown className='h-3.5 w-3.5' />}
              className={TASK_TOOLBAR_ICON_BUTTON_CLASSNAME}
            />
          </div>
        ) : null}
      </>
    );

  return (
    <div data-testid='tasks-workspace-subheader' className='contents'>
      <PageToolbar
        start={toolbarStart}
        end={toolbarEnd}
        className='h-(--app-shell-header-height) min-h-(--app-shell-header-height) max-sm:px-4'
        startClassName={
          mode === 'create' ? 'overflow-visible' : 'overflow-y-hidden'
        }
        endClassName='gap-0.5'
      />
    </div>
  );
}

export function TaskWorkspaceTitle({
  taskCount,
}: Readonly<{ taskCount: number }>) {
  return (
    <div className='flex h-full min-w-0 items-baseline gap-2'>
      <span className='truncate text-app font-semibold text-primary-token'>
        Tasks
      </span>
      {taskCount > 0 ? (
        <span className='text-3xs tabular-nums text-tertiary-token'>
          {taskCount === 1 ? '1 open' : `${taskCount} open`}
        </span>
      ) : null}
    </div>
  );
}

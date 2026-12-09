'use client';

import { Button, Input } from '@jovie/ui';
import { ArrowDown, ArrowUp, Plus, Settings2 } from 'lucide-react';
import { type FormEvent, useEffect, useRef } from 'react';
import { AppSegmentControl } from '@/components/atoms/AppSegmentControl';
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

export type TaskSubviewId = 'all' | 'mine' | 'jovie';

export interface TaskSubviewOption {
  readonly id: TaskSubviewId;
  readonly label: string;
  readonly count: number;
}

export interface TaskWorkspaceHeaderBarProps {
  readonly mode: 'default' | 'create';
  readonly draftTitle: string;
  readonly taskCount: number;
  readonly subviews: ReadonlyArray<TaskSubviewOption>;
  readonly activeSubview: TaskSubviewId;
  readonly onSubviewChange: (subview: TaskSubviewId) => void;
  readonly onDraftTitleChange: (value: string) => void;
  readonly onCancelCreate: () => void;
  readonly onSubmitCreate: (event: FormEvent<HTMLFormElement>) => void;
  readonly createPending: boolean;
  readonly filterCategories: ReadonlyArray<TableFilterDropdownCategory>;
  readonly onClearFilters: () => void;
  readonly onCreateTask: () => void;
  readonly viewMode: ViewMode;
  readonly showBoardOptions?: boolean;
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
  showBoardOptions = true,
  onViewModeChange,
  showCancelledColumn,
  onShowCancelledColumnChange,
  showTaskNavigation = false,
  canSelectPrevious = false,
  canSelectNext = false,
  onSelectPrevious,
  onSelectNext,
  subviews,
  activeSubview,
  onSubviewChange,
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
      <TaskSubviewTabs
        subviews={subviews}
        activeSubview={activeSubview}
        onSubviewChange={onSubviewChange}
        taskCount={taskCount}
      />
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
        {showBoardOptions ? (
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
        ) : null}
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
        startClassName='overflow-visible'
        endClassName='gap-0.5'
      />
    </div>
  );
}

export function TaskSubviewTabs({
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
            {taskCount === 1 ? '1 Task' : `${taskCount} Tasks`}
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

export type MobileTaskScope = 'all' | 'open' | 'done';

const MOBILE_TASK_SCOPE_OPTIONS = [
  ['all', 'All'],
  ['open', 'Open'],
  ['done', 'Closed'],
] as const satisfies ReadonlyArray<readonly [MobileTaskScope, string]>;

export function MobileTaskScopeTabs({
  scope,
  counts,
  onChange,
}: Readonly<{
  scope: MobileTaskScope;
  counts: Readonly<Record<MobileTaskScope, number>>;
  onChange: (scope: MobileTaskScope) => void;
}>) {
  return (
    <div className='px-3 pb-1 pt-2'>
      <div className='inline-flex rounded-full bg-surface-1 p-1'>
        {MOBILE_TASK_SCOPE_OPTIONS.map(([value, label]) => {
          const isActive = scope === value;

          return (
            <button
              key={value}
              type='button'
              onClick={() => onChange(value)}
              aria-pressed={isActive}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-2xs font-semibold transition-[background-color,color] duration-subtle',
                isActive
                  ? 'bg-[color-mix(in_oklab,var(--app-shell-content-surface)_96%,transparent)] text-primary-token shadow-[0_0_0_1px_color-mix(in_oklab,var(--app-shell-border)_72%,transparent)]'
                  : 'text-secondary-token hover:text-primary-token'
              )}
            >
              <span>{label}</span>
              <span className='text-3xs text-tertiary-token'>
                {counts[value]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

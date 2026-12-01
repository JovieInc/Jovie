'use client';

import { COPY_FALLBACKS } from '@/data/copyFallbacks';
// @coverage-via apps/web/tests/unit/dashboard/TasksPageClient.test.tsx

import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  UserAvatar,
} from '@jovie/ui';
import {
  ArrowLeft,
  ChevronDown,
  FileText,
  Layers,
  Sparkles,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  type ComponentPropsWithoutRef,
  type FormEvent,
  forwardRef,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { providerConfig } from '@/app/app/(shell)/dashboard/releases/config';
import { NavigationDestinationReady } from '@/components/features/dashboard/NavigationDestinationReady';
import { ReleaseTaskDueBadge } from '@/components/features/dashboard/release-tasks/ReleaseTaskDueBadge';
import {
  TASK_DATA_TABLE_MULTILINE_CELL_CONTENT_CLASSNAME,
  TaskDataTable,
} from '@/components/features/dashboard/tasks/TaskDataTable';
import { TaskDescriptionHelper } from '@/components/features/dashboard/tasks/TaskDescriptionHelper';
import {
  PriorityBars,
  TaskListRow,
} from '@/components/features/dashboard/tasks/TaskListRow';
import { TaskRowActionMenu } from '@/components/features/dashboard/tasks/TaskRowActionMenu';
import { toast } from '@/components/feedback';
import {
  HIDDEN_DIV_STYLES,
  useTextareaAutosize,
} from '@/components/jovie/hooks/useTextareaAutosize';
import { EntitySidebarShell } from '@/components/molecules/drawer';
import { EmptyState } from '@/components/molecules/EmptyState';
import {
  TOOLBAR_MENU_CONTENT_CLASS,
  TOOLBAR_MENU_SEPARATOR_CLASS,
  ToolbarMenuChoiceItem,
} from '@/components/molecules/menus/ToolbarMenuPrimitives';
import { ReleaseDueBadge } from '@/components/molecules/ReleaseDueBadge';
import {
  RichTextEditor,
  type RichTextEditorChange,
  type RichTextEditorHandle,
} from '@/components/organisms/RichTextEditor';
import { ReleaseSidebar } from '@/components/organisms/release-sidebar';
import {
  ShellListRowButton,
  TableEmptyState,
} from '@/components/organisms/table';
import { useViewMode } from '@/components/organisms/table/utils/useViewMode';
import { WorkspacePage } from '@/components/organisms/WorkspacePage';
import type { FilterPill } from '@/components/shell/pill-search.types';
import { APP_ROUTES } from '@/constants/routes';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useIsomorphicLayoutEffect } from '@/hooks/useIsomorphicLayoutEffect';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import { openChatWithPrompt } from '@/lib/chat/open-chat-with-prompt';
import { useReleaseEntityQuery } from '@/lib/queries/useReleaseEntityQuery';
import { useReviewTaskAgentWorkMutation } from '@/lib/queries/useTaskAssigneeMutations';
import {
  useCreateTaskMutation,
  useDeleteTaskMutation,
  useMoveTaskMutation,
  useUpdateTaskMutation,
} from '@/lib/queries/useTaskMutations';
import {
  useTaskAssigneesQuery,
  useTaskBoardQuery,
  useTaskQuery,
  useTasksQuery,
} from '@/lib/queries/useTasksQuery';
import { DEFAULT_RELEASE_TASK_TEMPLATE } from '@/lib/release-tasks/default-template';
import {
  emptyRichTextDocument,
  type RichTextDocument,
} from '@/lib/rich-text/document';
import { buildTaskPitchChatPrompt } from '@/lib/services/pitch/targets';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import { resolveQuickCaptureInput } from '@/lib/tasks/flow-routing';
import {
  compareTasksByBoardOrder,
  getVisibleTaskBoardStatuses,
} from '@/lib/tasks/task-board';
import {
  readTaskDescriptionHelper,
  type TaskDescriptionHelperPayload,
} from '@/lib/tasks/task-description-helper';
import { readTaskDescriptionContent } from '@/lib/tasks/task-rich-text';
import type {
  MoveTaskInput,
  TaskAssigneeDirectory,
  TaskAssigneeKind,
  TaskAssigneeSelection,
  TaskFilters,
  TaskPriority,
  TaskStatus,
  TaskView,
} from '@/lib/tasks/types';
import { getAccentCssVars } from '@/lib/ui/accent-palette';
import { cn } from '@/lib/utils';
import { TaskAssigneePicker } from './TaskAssigneePicker';
import { TaskBoard } from './TaskBoard';
import { TaskDelegationStrip } from './TaskDelegationStrip';
import {
  type TaskSubviewId,
  type TaskSubviewOption,
  TaskWorkspaceHeaderBar,
} from './TaskWorkspaceHeaderBar';
import { TaskWorkspaceLoadingRows } from './TaskWorkspaceLoadingRows';
import {
  buildTaskActionMenuItems,
  TASK_ASSIGNEE_OPTIONS,
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_OPTIONS,
} from './task-action-registry';
import { taskSearchFromPills } from './task-header-search';
import {
  getReleasePanelStatus,
  getTaskAssigneeVisual,
  getTaskPriorityVisual,
  getTaskStageVisual,
  getTaskStatusVisual,
  type ReleasePanelStatus,
  TASK_STATUS_LABEL_CLASSNAME,
} from './task-presentation';
import {
  TaskAssigneeLeadingVisual,
  TaskPriorityLeadingVisual,
  useTaskActions,
} from './use-task-actions';
import { useTaskAssignmentFlow } from './use-task-assignment-flow';

const columnHelper = createColumnHelper<TaskView>();

const NOOP = () => {};
const NOOP_TASK_OPEN = (_task: TaskView) => {};
const NOOP_TASK_STATUS_UPDATE = (_taskId: string, _status: TaskStatus) => {};
const NOOP_TASK_PRIORITY_UPDATE = (
  _taskId: string,
  _priority: TaskPriority
) => {};
const NOOP_TASK_ASSIGNEE_UPDATE = (
  _taskId: string,
  _selection: TaskAssigneeSelection
) => {};
const NOOP_ASSIGNEE_PICKER_OPEN = (_open: boolean) => {};

const TASK_WORKSPACE_PANE_CLASSNAME = 'min-h-0 overflow-hidden';
const TASK_VIEW_MODES: Array<'board' | 'list'> = ['board', 'list'];

type MobileTaskScope = 'all' | 'open' | 'done';
type TaskEditorSaveStatus =
  | 'idle'
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'conflict'
  | 'error';

const MOBILE_TASK_SCOPE_OPTIONS = [
  ['all', 'All'],
  ['open', 'Open'],
  ['done', 'Closed'],
] as const satisfies ReadonlyArray<readonly [MobileTaskScope, string]>;

function getTaskSubviewForAssigneeFilter(
  assigneeFilter: TaskAssigneeKind | 'all'
): TaskSubviewId {
  if (assigneeFilter === 'human') return 'mine';
  if (assigneeFilter === 'jovie') return 'jovie';
  if (assigneeFilter === 'agent') return 'agents';
  if (assigneeFilter === 'contact') return 'team';
  return 'all';
}

function getAssigneeFilterForTaskSubview(
  subview: TaskSubviewId
): TaskAssigneeKind | 'all' {
  if (subview === 'mine') return 'human';
  if (subview === 'jovie') return 'jovie';
  if (subview === 'agents') return 'agent';
  if (subview === 'team') return 'contact';
  return 'all';
}

function matchesAssigneeFilter(
  task: TaskView,
  filter: TaskAssigneeKind | 'all',
  meUserId: string | null
): boolean {
  if (filter === 'all') return true;
  if (filter === 'jovie') return task.assigneeKind === 'jovie';
  if (filter === 'agent') return task.assigneeKind === 'agent';
  if (filter === 'contact') {
    return (
      task.assigneeKind === 'contact' ||
      (task.assigneeKind === 'human' &&
        Boolean(task.assigneeUserId) &&
        Boolean(meUserId) &&
        task.assigneeUserId !== meUserId)
    );
  }
  return (
    task.assigneeKind === 'human' &&
    (!task.assigneeUserId || !meUserId || task.assigneeUserId === meUserId)
  );
}

function isTaskClosed(task: Readonly<TaskView>): boolean {
  return task.status === 'done' || task.status === 'cancelled';
}

function getMobileScopedTasks(
  tasks: ReadonlyArray<TaskView>,
  scope: MobileTaskScope
): TaskView[] {
  if (scope === 'open') {
    return tasks.filter(task => !isTaskClosed(task));
  }

  if (scope === 'done') {
    return tasks.filter(isTaskClosed);
  }

  return [...tasks];
}

function partitionTasksForMobile(tasks: ReadonlyArray<TaskView>): {
  readonly activeTasks: TaskView[];
  readonly completedTasks: TaskView[];
} {
  return {
    activeTasks: tasks.filter(task => !isTaskClosed(task)),
    completedTasks: tasks.filter(isTaskClosed),
  };
}

function resolveArtistName(
  profile: Readonly<{
    display_name?: string | null;
    username_normalized?: string | null;
    username?: string | null;
  }> | null
): string | null {
  return (
    profile?.display_name ??
    profile?.username_normalized ??
    profile?.username ??
    null
  );
}

function TaskReleasePanelStatus({
  status,
  onClose,
  onRetry,
}: Readonly<{
  status: ReleasePanelStatus;
  onClose: () => void;
  onRetry?: () => void;
}>) {
  const copy = {
    loading: {
      title: 'Loading release',
      body: 'Getting release context for this task.',
    },
    error: {
      title: "Couldn't load this release",
      body: 'We hit a problem loading this release. Try again when the connection settles.',
    },
    empty: {
      title: 'Release not found',
      body: 'This task links to a release that is no longer in this profile.',
    },
  } satisfies Record<ReleasePanelStatus, { title: string; body: string }>;

  const state = copy[status];

  return (
    <EntitySidebarShell
      isOpen
      width={344}
      ariaLabel='Release Details'
      title='Release'
      onClose={onClose}
      scrollStrategy='shell'
      workspaceSurface='raised'
      data-testid='task-release-panel-status'
    >
      <div
        className='rounded-lg border border-subtle bg-surface-1 px-3 py-3'
        data-testid={`task-release-panel-${status}`}
      >
        {status === 'loading' ? (
          <div className='mb-3 h-20 rounded-md skeleton' aria-hidden='true' />
        ) : null}
        <p className='text-sm font-medium text-primary-token'>{state.title}</p>
        <p className='mt-1 text-xs leading-5 text-secondary-token'>
          {state.body}
        </p>
        {status === 'error' && onRetry ? (
          <Button
            type='button'
            size='sm'
            variant='secondary'
            className='mt-3'
            onClick={onRetry}
          >
            Retry
          </Button>
        ) : null}
      </div>
    </EntitySidebarShell>
  );
}

function TaskMetaMenuNumber({
  task,
  onOpenRelease,
  onUpdateStatus,
  onUpdatePriority,
  onUpdateAssignee,
}: Readonly<{
  task: TaskView;
  onOpenRelease: (task: TaskView) => void;
  onUpdateStatus: (status: TaskStatus) => void;
  onUpdatePriority: (priority: TaskPriority) => void;
  onUpdateAssignee: (assigneeKind: TaskAssigneeKind) => void;
}>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <TaskMetaTrigger ariaLabel='Open Task Controls'>
          <span className='inline-flex items-center gap-1 text-2xs font-semibold text-tertiary-token'>
            <span className='shrink-0'>J-{task.taskNumber}</span>
            <ChevronDown className='h-3 w-3 shrink-0 text-tertiary-token' />
          </span>
        </TaskMetaTrigger>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        sideOffset={8}
        data-menu-surface='toolbar'
        className={TOOLBAR_MENU_CONTENT_CLASS}
      >
        {task.releaseId ? (
          <ToolbarMenuChoiceItem
            active={false}
            leadingVisual={<Layers className='h-4 w-4' />}
            label='Open Release'
            onSelect={() => onOpenRelease(task)}
          />
        ) : null}
        {task.releaseId ? (
          <DropdownMenuSeparator className={TOOLBAR_MENU_SEPARATOR_CLASS} />
        ) : null}
        {TASK_STATUS_OPTIONS.map(([value, label]) => {
          return (
            <ToolbarMenuChoiceItem
              key={value}
              active={task.status === value}
              leadingVisual={<TaskStatusLeadingVisual status={value} />}
              label={label}
              onSelect={() => onUpdateStatus(value)}
              disabled={task.status === value}
            />
          );
        })}
        <DropdownMenuSeparator className={TOOLBAR_MENU_SEPARATOR_CLASS} />
        {TASK_PRIORITY_OPTIONS.map(([value, label]) => {
          return (
            <ToolbarMenuChoiceItem
              key={value}
              active={task.priority === value}
              leadingVisual={<TaskPriorityLeadingVisual priority={value} />}
              label={label}
              onSelect={() => onUpdatePriority(value)}
              disabled={task.priority === value}
            />
          );
        })}
        <DropdownMenuSeparator className={TOOLBAR_MENU_SEPARATOR_CLASS} />
        {TASK_ASSIGNEE_OPTIONS.map(([value, label]) => {
          return (
            <ToolbarMenuChoiceItem
              key={value}
              active={task.assigneeKind === value}
              leadingVisual={
                <span aria-hidden='true'>
                  <TaskAssigneeLeadingVisual assigneeKind={value} />
                </span>
              }
              label={label}
              onSelect={() => onUpdateAssignee(value)}
              disabled={task.assigneeKind === value}
            />
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TaskStageInline({
  task,
  withChevron = false,
}: Readonly<{
  task: TaskView;
  withChevron?: boolean;
}>) {
  const stage = getTaskStageVisual(task.status, task.agentStatus);
  const accent = getAccentCssVars(stage.accent);
  const StageIcon = stage.icon;

  return (
    <span
      className='inline-flex items-center gap-1.5 text-secondary-token'
      title={`Progress ${stage.label}`}
    >
      <StageIcon
        className={cn('h-3.5 w-3.5', task.status === 'done' && 'fill-current')}
        style={{ color: accent.solid }}
      />
      <span
        className={cn(
          'font-semibold text-secondary-token',
          TASK_STATUS_LABEL_CLASSNAME
        )}
      >
        {stage.label}
      </span>
      {withChevron ? (
        <ChevronDown className='h-3 w-3 shrink-0 text-tertiary-token' />
      ) : null}
    </span>
  );
}

function TaskPriorityInline({
  priority,
  withChevron = false,
}: Readonly<{
  priority: TaskPriority;
  withChevron?: boolean;
}>) {
  const visual = getTaskPriorityVisual(priority);
  const accent = getAccentCssVars(visual.accent);

  return (
    <span
      className='inline-flex items-center gap-1.5 text-secondary-token'
      title={`Priority ${visual.label}`}
    >
      <PriorityBars bars={visual.bars} accentColor={accent.solid} />
      <span className='font-semibold text-secondary-token'>{visual.label}</span>
      {withChevron ? (
        <ChevronDown className='h-3 w-3 shrink-0 text-tertiary-token' />
      ) : null}
    </span>
  );
}

function TaskAssigneeInline({
  assigneeKind,
  artistName,
  assigneeName,
  assigneeRole,
  assigneeAgentKind,
  withChevron = false,
  compact = false,
}: Readonly<{
  assigneeKind: TaskAssigneeKind;
  artistName?: string | null;
  assigneeName?: string | null;
  assigneeRole?: string | null;
  assigneeAgentKind?: TaskView['assigneeAgentKind'];
  withChevron?: boolean;
  compact?: boolean;
}>) {
  const meta = getTaskAssigneeVisual(assigneeKind, artistName, {
    name: assigneeName,
    role: assigneeRole,
    agentKind: assigneeAgentKind,
  });
  const accent = getAccentCssVars(meta.accent);

  return (
    <span
      className='inline-flex items-center gap-2 text-secondary-token'
      title={
        meta.roleLabel
          ? `Assignee ${meta.label} · ${meta.roleLabel}`
          : `Assignee ${meta.label}`
      }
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
      {compact ? (
        <span className='sr-only'>{meta.label}</span>
      ) : (
        <span className='max-w-40 truncate font-semibold text-secondary-token'>
          {meta.label}
        </span>
      )}
      {withChevron ? (
        <ChevronDown className='h-3 w-3 shrink-0 text-tertiary-token' />
      ) : null}
    </span>
  );
}

function TaskStatusLeadingVisual({
  status,
}: Readonly<{
  status: TaskStatus;
}>) {
  const visual = getTaskStatusVisual(status);
  const accent = getAccentCssVars(visual.accent);
  const StatusIcon = visual.icon;

  return (
    <StatusIcon
      className={cn('h-4 w-4', visual.filled && 'fill-current')}
      style={{ color: accent.solid }}
    />
  );
}

const TaskMetaTrigger = forwardRef<
  HTMLButtonElement,
  ComponentPropsWithoutRef<'button'> & {
    ariaLabel: string;
  }
>(function TaskMetaTrigger({ children, ariaLabel, className, ...props }, ref) {
  // The accessible name must contain the visible value (WCAG 2.5.3 Label in
  // Name; axe label-content-name-mismatch since @axe-core/playwright 4.14).
  // Name the control from its content: a visually hidden action prefix
  // followed by the visible value, so the name always includes what is shown.
  return (
    <button
      ref={ref}
      type='button'
      className={cn(
        'press -mx-2 relative inline-flex h-7 min-w-0 items-center rounded-full px-2 text-secondary-token transition-[background-color,color] duration-subtle before:absolute before:left-1/2 before:top-1/2 before:h-11 before:min-w-11 before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""] hover:bg-[color-mix(in_oklab,var(--linear-bg-surface-1)_70%,transparent)] hover:text-primary-token data-[state=open]:bg-[color-mix(in_oklab,var(--linear-bg-surface-1)_82%,transparent)] data-[state=open]:text-primary-token sm:before:h-7 sm:before:min-w-0',
        className
      )}
      {...props}
    >
      <span className='sr-only'>{ariaLabel}</span> {children}
    </button>
  );
});

function toAssigneeSelection(task: TaskView): TaskAssigneeSelection {
  return {
    assigneeKind: task.assigneeKind,
    assigneeUserId: task.assigneeUserId ?? null,
    assigneeAgentId: task.assigneeAgentId ?? null,
    assigneeContactPersonId: task.assigneeContactPersonId ?? null,
    label: task.assigneeName ?? null,
    roleLabel: task.assigneeRole ?? null,
  };
}

function findTemplateDescriptionHelper(
  title: string,
  category: string | null
): TaskDescriptionHelperPayload | null {
  return (
    DEFAULT_RELEASE_TASK_TEMPLATE.find(
      item =>
        item.descriptionHelper &&
        item.title === title &&
        item.category === category
    )?.descriptionHelper ?? null
  );
}

function TaskDocumentPanel({
  task,
  title,
  description,
  descriptionContent,
  saveStatus,
  onTitleChange,
  onDescriptionChange,
  onRetrySave,
  onResolveConflict,
  onClose,
  onOpenRelease,
  onUpdateStatus,
  onUpdatePriority,
  onUpdateAssignee,
  assigneeDirectory,
  assigneePickerOpen,
  onAssigneePickerOpenChange,
  onRunWithJovie,
  onApproveAgentWork,
  onRequestAgentChanges,
  reviewPending,
  actionItems,
  artistName,
  isDesktopLayout,
  compactMetadata = false,
}: Readonly<{
  task: TaskView | null;
  title: string;
  description: string;
  descriptionContent: RichTextDocument;
  saveStatus: TaskEditorSaveStatus;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (change: RichTextEditorChange) => void;
  onRetrySave: () => void;
  onResolveConflict: () => void;
  onClose: () => void;
  onOpenRelease: (task: TaskView) => void;
  onUpdateStatus: (taskId: string, status: TaskStatus) => void;
  onUpdatePriority: (taskId: string, priority: TaskPriority) => void;
  onUpdateAssignee: (taskId: string, selection: TaskAssigneeSelection) => void;
  assigneeDirectory: TaskAssigneeDirectory | undefined;
  assigneePickerOpen: boolean;
  onAssigneePickerOpenChange: (open: boolean) => void;
  onRunWithJovie: (task: TaskView) => void;
  onApproveAgentWork: (task: TaskView) => void;
  onRequestAgentChanges: (task: TaskView) => void;
  reviewPending: boolean;
  actionItems: ReturnType<typeof buildTaskActionMenuItems>;
  artistName?: string | null;
  isDesktopLayout: boolean;
  compactMetadata?: boolean;
}>) {
  const descriptionEditorRef = useRef<RichTextEditorHandle>(null);
  const [descriptionHelperDismissed, setDescriptionHelperDismissed] =
    useState(false);
  const metadataDescriptionHelper = readTaskDescriptionHelper(task?.metadata);
  const descriptionHelper =
    metadataDescriptionHelper ??
    (task?.releaseId
      ? findTemplateDescriptionHelper(task.title, task.category)
      : null);
  const showDescriptionHelper = Boolean(
    task &&
      descriptionHelper &&
      description.trim() === '' &&
      !descriptionHelperDismissed
  );

  useEffect(() => {
    setDescriptionHelperDismissed(false);
  }, [task?.id]);

  const focusDescriptionEditor = useCallback(() => {
    globalThis.requestAnimationFrame(() => {
      descriptionEditorRef.current?.focus();
    });
  }, []);

  const beginDescriptionEditing = useCallback(() => {
    setDescriptionHelperDismissed(true);
    focusDescriptionEditor();
  }, [focusDescriptionEditor]);

  const handleDescriptionFocus = useCallback(() => {
    if (descriptionHelper && description.trim() === '') {
      setDescriptionHelperDismissed(true);
    }
  }, [description, descriptionHelper]);

  if (!task) {
    return (
      <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-2 pb-2 pr-2 pt-2'>
        <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
          <div
            className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
            data-testid='task-document-scroll-region'
          >
            <div className='flex min-h-full items-center justify-center px-6 py-6'>
              <EmptyState
                icon={<FileText className='h-4 w-4' strokeWidth={2} />}
                heading='No Task Selected'
                description='Choose a task from the list to view its details.'
                className='max-w-sm py-8'
                testId='task-document-empty-state'
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const hasRelease = Boolean(task.releaseId && task.releaseTitle);

  return (
    <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-2 pb-2 pr-2 pt-2'>
      <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
        <div
          className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
          data-testid='task-document-scroll-region'
        >
          <div className='mx-auto flex w-full max-w-xl flex-col gap-4 px-4 pb-6 pt-5 sm:px-5 sm:pb-7 sm:pt-6'>
            <div className='flex min-w-0 items-start gap-2'>
              <div className='min-w-0 flex-1'>
                <TaskTitleEditor value={title} onChange={onTitleChange} />
              </div>
              <TaskRowActionMenu items={actionItems} />
            </div>

            <div
              className={cn(
                'flex items-center border-b border-[color-mix(in_oklab,var(--app-shell-frame-seam)_68%,transparent)] pb-2 text-3xs text-secondary-token',
                compactMetadata
                  ? 'flex-nowrap gap-1'
                  : 'flex-wrap gap-x-2 gap-y-1'
              )}
            >
              <TaskMetaMenuNumber
                task={task}
                onOpenRelease={onOpenRelease}
                onUpdateStatus={status => onUpdateStatus(task.id, status)}
                onUpdatePriority={priority =>
                  onUpdatePriority(task.id, priority)
                }
                onUpdateAssignee={assigneeKind =>
                  onUpdateAssignee(task.id, { assigneeKind })
                }
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <TaskMetaTrigger ariaLabel='Change Task Status'>
                    <TaskStageInline task={task} withChevron />
                  </TaskMetaTrigger>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align='start'
                  sideOffset={8}
                  data-menu-surface='toolbar'
                  className={TOOLBAR_MENU_CONTENT_CLASS}
                >
                  {TASK_STATUS_OPTIONS.map(([value, label]) => {
                    return (
                      <ToolbarMenuChoiceItem
                        key={value}
                        active={task.status === value}
                        leadingVisual={
                          <TaskStatusLeadingVisual status={value} />
                        }
                        label={label}
                        onSelect={() => onUpdateStatus(task.id, value)}
                        disabled={task.status === value}
                      />
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <TaskMetaTrigger ariaLabel='Change Task Priority'>
                    <TaskPriorityInline priority={task.priority} withChevron />
                  </TaskMetaTrigger>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align='start'
                  sideOffset={8}
                  data-menu-surface='toolbar'
                  className={TOOLBAR_MENU_CONTENT_CLASS}
                >
                  {TASK_PRIORITY_OPTIONS.map(([value, label]) => {
                    return (
                      <ToolbarMenuChoiceItem
                        key={value}
                        active={task.priority === value}
                        leadingVisual={
                          <TaskPriorityLeadingVisual priority={value} />
                        }
                        label={label}
                        onSelect={() => onUpdatePriority(task.id, value)}
                        disabled={task.priority === value}
                      />
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
              <TaskAssigneePicker
                open={assigneePickerOpen}
                onOpenChange={onAssigneePickerOpenChange}
                value={toAssigneeSelection(task)}
                directory={assigneeDirectory}
                onSelect={selection => onUpdateAssignee(task.id, selection)}
                trigger={
                  <TaskMetaTrigger ariaLabel='Change Task Assignee'>
                    <TaskAssigneeInline
                      assigneeKind={task.assigneeKind}
                      artistName={artistName}
                      assigneeName={task.assigneeName}
                      assigneeRole={task.assigneeRole}
                      assigneeAgentKind={task.assigneeAgentKind}
                      withChevron
                      compact={compactMetadata}
                    />
                  </TaskMetaTrigger>
                }
              />
              {task.dueAt ? (
                <ReleaseTaskDueBadge
                  dueDate={task.dueAt}
                  dueDaysOffset={null}
                  isCompleted={task.status === 'done'}
                />
              ) : null}
              {hasRelease ? (
                <button
                  type='button'
                  onClick={() => onOpenRelease(task)}
                  className='press inline-flex min-w-0 items-center gap-1 text-secondary-token transition-colors hover:text-primary-token'
                >
                  <Layers className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
                  <span className='truncate font-semibold'>
                    {task.releaseTitle}
                  </span>
                </button>
              ) : null}
              {isDesktopLayout ? null : (
                <button
                  type='button'
                  onClick={onClose}
                  aria-label='Back To Task List'
                  className='press relative inline-flex h-8 w-8 items-center justify-center rounded-full before:absolute before:h-10 before:min-w-10 before:content-[""] text-tertiary-token transition-colors hover:bg-surface-1 hover:text-primary-token'
                >
                  <ArrowLeft className='h-4 w-4' />
                </button>
              )}
            </div>

            <TaskDelegationStrip
              task={task}
              resolvedRoleLabel={
                task.assigneeKind === 'contact'
                  ? assigneeDirectory?.contacts.find(
                      c => c.id === task.assigneeContactPersonId
                    )?.roleLabel
                  : task.assigneeRole
              }
              resolvedEmail={
                task.assigneeKind === 'contact'
                  ? assigneeDirectory?.contacts.find(
                      c => c.id === task.assigneeContactPersonId
                    )?.email
                  : task.assigneeEmail
              }
              reviewPending={reviewPending}
              onRunWithJovie={onRunWithJovie}
              onApproveAgentWork={onApproveAgentWork}
              onRequestAgentChanges={onRequestAgentChanges}
              onTakeOver={target =>
                onUpdateAssignee(target.id, {
                  assigneeKind: 'human',
                  assigneeUserId: assigneeDirectory?.me?.userId ?? null,
                  label: 'Me',
                })
              }
            />

            <div className='relative min-h-130'>
              <RichTextEditor
                key={task.id}
                ref={descriptionEditorRef}
                content={descriptionContent}
                onChange={onDescriptionChange}
                ariaLabel='Task Description'
                placeholder={
                  showDescriptionHelper
                    ? ''
                    : 'Write context, decisions, and next steps…'
                }
                onFocus={handleDescriptionFocus}
                minHeight='32.5rem'
                statusLabel={
                  saveStatus === 'saving'
                    ? 'Saving…'
                    : saveStatus === 'saved'
                      ? 'Saved'
                      : saveStatus === 'error'
                        ? 'Not saved'
                        : saveStatus === 'conflict'
                          ? 'Conflict · reload task changes'
                          : saveStatus === 'dirty'
                            ? 'Edited'
                            : 'Up to date'
                }
                statusTone={
                  saveStatus === 'saving'
                    ? 'pending'
                    : saveStatus === 'saved'
                      ? 'success'
                      : saveStatus === 'error'
                        ? 'error'
                        : saveStatus === 'conflict'
                          ? 'error'
                          : 'neutral'
                }
                statusAction={
                  saveStatus === 'error'
                    ? { label: 'Retry', onClick: onRetrySave }
                    : saveStatus === 'conflict'
                      ? { label: 'Reload', onClick: onResolveConflict }
                      : undefined
                }
              />
              {showDescriptionHelper && descriptionHelper ? (
                <TaskDescriptionHelper
                  helper={descriptionHelper}
                  onBeginEditing={beginDescriptionEditing}
                />
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskTitleEditor({
  value,
  onChange,
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
}>) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { measuredHeight, isAtMaxHeight, containerRef, hiddenDivRef } =
    useTextareaAutosize({
      value,
      minHeight: 48,
      maxHeight: 176,
      textareaRef,
    });

  return (
    <div ref={containerRef} className='relative min-w-0'>
      <textarea
        ref={textareaRef}
        value={value}
        rows={1}
        aria-label='Task Title'
        onChange={event => onChange(event.target.value)}
        placeholder={COPY_FALLBACKS.task}
        className='w-full resize-none rounded-md border-0 bg-transparent px-0 py-0 text-[1.75rem] font-semibold leading-[1.15] tracking-normal text-primary-token outline-none placeholder:text-[color-mix(in_oklab,var(--text-tertiary)_80%,transparent)] transition-colors duration-fast focus:outline-none! focus-visible:ring-0! focus:shadow-none! focus-visible:bg-[color-mix(in_oklab,var(--linear-border-focus)_16%,transparent)]'
        style={{
          height: measuredHeight,
          overflowY: isAtMaxHeight ? 'auto' : 'hidden',
          boxShadow: 'none',
        }}
      />
      <div
        ref={hiddenDivRef}
        aria-hidden='true'
        style={{
          ...HIDDEN_DIV_STYLES,
          fontSize: '1.75rem',
          lineHeight: '1.15',
          fontWeight: 620,
          letterSpacing: '0',
          padding: '0',
        }}
      />
    </div>
  );
}

function TaskEmptyState({
  hasFilters,
  onClearFilters,
  onOpenComposer,
  onOpenReleases,
}: Readonly<{
  hasFilters: boolean;
  onClearFilters: () => void;
  onOpenComposer: () => void;
  onOpenReleases: () => void;
}>) {
  return (
    <TableEmptyState
      heading={
        hasFilters ? 'No Tasks Match Your Filters' : 'Your Task List Is Empty'
      }
      description={
        hasFilters
          ? 'Try widening the filters or search query.'
          : 'Create your first task, or tasks will appear automatically when you set up a release.'
      }
      className='min-h-90'
      action={
        hasFilters
          ? {
              label: 'Clear Filters',
              onClick: onClearFilters,
              variant: 'secondary',
            }
          : { label: 'New Task', onClick: onOpenComposer }
      }
      secondaryAction={
        hasFilters
          ? undefined
          : { label: 'Set Up Release', onClick: onOpenReleases }
      }
    />
  );
}

function TaskErrorState({
  onRetry,
}: Readonly<{
  onRetry: () => void;
}>) {
  return (
    <div className='flex min-h-0 flex-1 items-center justify-center px-3 py-4'>
      <TableEmptyState
        heading="Couldn't Load Tasks"
        description='Try reloading the task list.'
        className='min-h-60 max-w-md'
        action={{ label: 'Retry', onClick: onRetry, variant: 'secondary' }}
      />
    </div>
  );
}

function MobileTaskScopeTabs({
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

function MobileTaskSection({
  title,
  tasks,
  selectedTaskId,
  artistName,
  onOpenTask,
  onOpenRelease,
  showAssignee,
}: Readonly<{
  title: string;
  tasks: ReadonlyArray<TaskView>;
  selectedTaskId: string | null;
  artistName?: string | null;
  onOpenTask: (task: TaskView) => void;
  onOpenRelease: (task: TaskView) => void;
  showAssignee: boolean;
}>) {
  if (tasks.length === 0) {
    return null;
  }

  return (
    <section className='px-4 pb-4'>
      <div className='mb-2 flex items-center justify-between px-1'>
        <h2 className='text-2xs font-semibold text-tertiary-token'>{title}</h2>
        <span className='text-3xs text-tertiary-token'>{tasks.length}</span>
      </div>
      <div className='space-y-1 overflow-hidden rounded-2xl bg-[color-mix(in_oklab,var(--app-shell-content-surface)_98%,transparent)] p-1 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--app-shell-border)_65%,transparent)]'>
        {tasks.map(task => (
          <MobileTaskListItem
            key={task.id}
            task={task}
            artistName={artistName}
            onOpenTask={onOpenTask}
            onOpenRelease={onOpenRelease}
            isSelected={task.id === selectedTaskId}
            showAssignee={showAssignee}
          />
        ))}
      </div>
    </section>
  );
}

function MobileTaskListItem({
  task,
  artistName,
  onOpenTask,
  onOpenRelease,
  isSelected,
  showAssignee,
}: Readonly<{
  task: TaskView;
  artistName?: string | null;
  onOpenTask: (task: TaskView) => void;
  onOpenRelease: (task: TaskView) => void;
  isSelected: boolean;
  showAssignee: boolean;
}>) {
  const stage = getTaskStageVisual(task.status, task.agentStatus);
  const priority = getTaskPriorityVisual(task.priority);
  const assignee = getTaskAssigneeVisual(task.assigneeKind, artistName);
  const accent = getAccentCssVars(stage.accent);
  const priorityAccent = getAccentCssVars(priority.accent);
  const StageIcon = stage.icon;

  return (
    <ShellListRowButton
      onClick={() => onOpenTask(task)}
      data-testid='mobile-task-row'
      isSelected={isSelected}
      className='flex w-full items-start gap-3 px-3 py-2.5 text-left'
    >
      <span
        className='mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center'
        style={{ color: accent.solid }}
      >
        <StageIcon
          className={cn(
            'h-3.5 w-3.5',
            task.status === 'done' && 'fill-current'
          )}
        />
      </span>

      <span className='min-w-0 flex-1'>
        <span className='block truncate text-sm font-semibold leading-tight text-primary-token'>
          {task.title}
        </span>
        <span className='mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-3xs text-secondary-token'>
          <span className={cn('truncate', TASK_STATUS_LABEL_CLASSNAME)}>
            {stage.label}
          </span>
          <span className='text-tertiary-token'>J-{task.taskNumber}</span>
          <span className='inline-flex items-center gap-1'>
            <PriorityBars
              bars={priority.bars}
              accentColor={priorityAccent.solid}
            />
            <span>{priority.label}</span>
          </span>
          {showAssignee ? (
            <span className='truncate'>{assignee.label}</span>
          ) : null}
        </span>
        {task.releaseTitle ? (
          <span className='mt-1.5 flex min-w-0 items-center gap-1.5 text-3xs text-tertiary-token'>
            <Layers className='h-3 w-3 shrink-0' />
            <span className='min-w-0 truncate'>{task.releaseTitle}</span>
          </span>
        ) : null}
      </span>

      <span className='mt-0.5 flex shrink-0 flex-col items-end gap-1'>
        {task.dueAt ? (
          <ReleaseDueBadge
            dueDate={task.dueAt}
            dueDaysOffset={null}
            isCompleted={task.status === 'done' || task.status === 'cancelled'}
          />
        ) : null}
        {task.releaseTitle ? (
          <span className='text-3xs font-semibold text-tertiary-token'>
            Release
          </span>
        ) : null}
      </span>
    </ShellListRowButton>
  );
}

export function TasksPageClient() {
  const router = useRouter();
  const { selectedProfile } = useDashboardData();
  const isDesktopTaskLayout = useBreakpoint('lg');
  const [hasResolvedResponsiveLayout, setHasResolvedResponsiveLayout] =
    useState(false);
  const canShowTaskDocumentAlongsideReleaseSidebar = useMediaQuery(
    '(min-width: 1720px)'
  );
  const [headerMode, setHeaderMode] = useState<'default' | 'create'>('default');
  const [pills, setPills] = useState<FilterPill[]>([]);
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>(
    'all'
  );
  const [assigneeFilter, setAssigneeFilter] = useState<
    TaskAssigneeKind | 'all'
  >('human');
  const [mobileScope, setMobileScope] = useState<MobileTaskScope>('all');
  const [showCancelledColumn, setShowCancelledColumn] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftAssignee, setDraftAssignee] = useState<TaskAssigneeSelection>({
    assigneeKind: 'human',
  });
  const [draftAssigneeExplicit, setDraftAssigneeExplicit] = useState(false);
  const [draftAssigneePickerOpen, setDraftAssigneePickerOpen] = useState(false);
  const [assigneePickerOpen, setAssigneePickerOpen] = useState(false);
  const [taskPendingDelete, setTaskPendingDelete] = useState<TaskView | null>(
    null
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(
    null
  );
  const [editorTitle, setEditorTitle] = useState('');
  const [editorDescription, setEditorDescription] = useState('');
  const [editorDescriptionContent, setEditorDescriptionContent] =
    useState<RichTextDocument>(emptyRichTextDocument);
  const [editorSaveStatus, setEditorSaveStatus] =
    useState<TaskEditorSaveStatus>('idle');
  const [editorSavingTaskIds, setEditorSavingTaskIds] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const [editorTaskId, setEditorTaskId] = useState<string | null>(null);
  const editorRevisionRef = useRef(0);
  const editorSaveRequestRef = useRef(0);
  const editorExpectedMutationVersionRef = useRef<number | null>(null);
  const latestSelectedTaskIdRef = useRef<string | null>(null);
  const deferredPills = useDeferredValue(pills);
  const searchFilter = useMemo(
    () => taskSearchFromPills(deferredPills),
    [deferredPills]
  );
  const {
    viewMode,
    setViewMode,
    isHydrated: isViewModeHydrated,
  } = useViewMode({
    storageKey: 'jovie-dashboard-tasks-view-mode',
    defaultMode: 'list',
    availableModes: TASK_VIEW_MODES,
  });
  const isBoardMode = isDesktopTaskLayout && viewMode === 'board';
  const profileId = selectedProfile?.id;

  useIsomorphicLayoutEffect(() => {
    setHasResolvedResponsiveLayout(true);
  }, []);

  const createTaskMutation = useCreateTaskMutation();
  const deleteTaskMutation = useDeleteTaskMutation();
  const updateTaskMutation = useUpdateTaskMutation();
  const moveTaskMutation = useMoveTaskMutation();
  const reviewAgentWorkMutation = useReviewTaskAgentWorkMutation();
  const { mutateAsync: deleteTaskAsync } = deleteTaskMutation;
  const { mutate: updateTask, mutateAsync: updateTaskAsync } =
    updateTaskMutation;
  const { mutate: moveTask } = moveTaskMutation;
  const { data: assigneeDirectory } = useTaskAssigneesQuery(profileId, {
    enabled: Boolean(profileId),
  });
  const meUserId = assigneeDirectory?.me?.userId ?? null;
  const selectedReleaseQuery = useReleaseEntityQuery(
    profileId ?? '',
    selectedReleaseId ?? ''
  );
  const listFilters = useMemo<TaskFilters>(
    () => ({
      limit: 100,
      ...(searchFilter ? { search: searchFilter } : {}),
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
      ...(priorityFilter !== 'all' ? { priority: priorityFilter } : {}),
    }),
    [priorityFilter, searchFilter, statusFilter]
  );
  const boardFilters = useMemo<Omit<TaskFilters, 'status'>>(
    () => ({
      limit: 100,
      ...(searchFilter ? { search: searchFilter } : {}),
      ...(priorityFilter !== 'all' ? { priority: priorityFilter } : {}),
    }),
    [priorityFilter, searchFilter]
  );
  const visibleBoardStatuses = useMemo(
    () =>
      getVisibleTaskBoardStatuses({
        statusFilter,
        showCancelled: showCancelledColumn,
      }),
    [showCancelledColumn, statusFilter]
  );
  const isTaskLayoutReady = hasResolvedResponsiveLayout && isViewModeHydrated;
  const shouldFetchBoard =
    isTaskLayoutReady && isBoardMode && Boolean(profileId);
  const shouldFetchList =
    isTaskLayoutReady && !isBoardMode && Boolean(profileId);

  const { data, isLoading, isError, refetch } = useTasksQuery(
    profileId,
    listFilters,
    {
      enabled: shouldFetchList,
    }
  );
  const {
    data: boardData,
    isLoading: isBoardLoading,
    isError: isBoardError,
    refetch: refetchBoard,
  } = useTaskBoardQuery(profileId, boardFilters, {
    enabled: shouldFetchBoard,
  });

  const boardTasks = useMemo(
    () => boardData?.columns.flatMap(column => column.tasks) ?? [],
    [boardData?.columns]
  );
  const filteredBoardData = useMemo(() => {
    if (!boardData || assigneeFilter === 'all') return boardData;

    return {
      ...boardData,
      columns: boardData.columns.map(column => {
        const filteredTasks = column.tasks.filter(task =>
          matchesAssigneeFilter(task, assigneeFilter, meUserId)
        );

        return {
          ...column,
          tasks: filteredTasks,
          totalCount: filteredTasks.length,
          nextCursor: null,
        };
      }),
    };
  }, [assigneeFilter, boardData, meUserId]);
  const taskSubviewBaseTasks = useMemo(() => {
    return data?.tasks ?? boardTasks;
  }, [boardTasks, data?.tasks]);
  const taskSubviewOptions = useMemo<readonly TaskSubviewOption[]>(() => {
    const agentCount = taskSubviewBaseTasks.filter(task =>
      matchesAssigneeFilter(task, 'agent', meUserId)
    ).length;
    const teamCount = taskSubviewBaseTasks.filter(task =>
      matchesAssigneeFilter(task, 'contact', meUserId)
    ).length;

    const options: TaskSubviewOption[] = [
      { id: 'all', label: 'All', count: taskSubviewBaseTasks.length },
      {
        id: 'mine',
        label: 'Assigned To Me',
        count: taskSubviewBaseTasks.filter(task =>
          matchesAssigneeFilter(task, 'human', meUserId)
        ).length,
      },
      {
        id: 'jovie',
        label: 'Assigned To Jovie',
        count: taskSubviewBaseTasks.filter(task =>
          matchesAssigneeFilter(task, 'jovie', meUserId)
        ).length,
      },
    ];

    if (agentCount > 0 || (assigneeDirectory?.agents.length ?? 0) > 0) {
      options.push({ id: 'agents', label: 'Agents', count: agentCount });
    }
    if (
      teamCount > 0 ||
      (assigneeDirectory?.contacts.length ?? 0) > 0 ||
      (assigneeDirectory?.team.length ?? 0) > 0
    ) {
      options.push({ id: 'team', label: 'Team', count: teamCount });
    }

    return options;
  }, [
    assigneeDirectory?.agents,
    assigneeDirectory?.contacts,
    assigneeDirectory?.team,
    meUserId,
    taskSubviewBaseTasks,
  ]);
  const tasks = useMemo(() => {
    const filtered =
      assigneeFilter === 'all'
        ? taskSubviewBaseTasks
        : taskSubviewBaseTasks.filter(task =>
            matchesAssigneeFilter(task, assigneeFilter, meUserId)
          );

    return [...filtered].sort(compareTasksByBoardOrder);
  }, [assigneeFilter, meUserId, taskSubviewBaseTasks]);
  const activeTaskSubview = getTaskSubviewForAssigneeFilter(assigneeFilter);
  const setTaskSubview = useCallback((subview: TaskSubviewId) => {
    setAssigneeFilter(getAssigneeFilterForTaskSubview(subview));
    setMobileScope('all');
  }, []);
  const mobileScopedTasks = useMemo(
    () => getMobileScopedTasks(tasks, mobileScope),
    [mobileScope, tasks]
  );
  const visibleTasks = isDesktopTaskLayout ? tasks : mobileScopedTasks;
  const visibleBoardTaskCount = useMemo(
    () =>
      (filteredBoardData?.columns ?? [])
        .filter(column => visibleBoardStatuses.includes(column.status))
        .reduce((total, column) => total + column.totalCount, 0),
    [filteredBoardData?.columns, visibleBoardStatuses]
  );
  const effectiveSelectedTaskId = selectedTaskId;
  const { data: selectedTaskData } = useTaskQuery(
    effectiveSelectedTaskId,
    profileId
  );
  const selectedTask =
    selectedTaskData ??
    visibleTasks.find(task => task.id === effectiveSelectedTaskId) ??
    boardTasks.find(task => task.id === effectiveSelectedTaskId) ??
    tasks.find(task => task.id === effectiveSelectedTaskId) ??
    null;
  const selectedRelease = selectedReleaseQuery.data ?? null;
  const shouldPrioritizeRightPanel =
    Boolean(selectedReleaseId) && !canShowTaskDocumentAlongsideReleaseSidebar;
  const artistName = resolveArtistName(selectedProfile);
  const hasFilters =
    pills.length > 0 ||
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    assigneeFilter !== 'human';
  const isResolvingProfile = !profileId;
  const hasActiveTaskData = isBoardMode
    ? boardData !== undefined
    : data !== undefined;
  const isResolvingTaskLayout = !isTaskLayoutReady && !hasActiveTaskData;
  const isActiveBoardLoading =
    isResolvingProfile ||
    isResolvingTaskLayout ||
    (isBoardLoading && boardData === undefined);
  const isActiveListLoading =
    isResolvingProfile ||
    isResolvingTaskLayout ||
    (isLoading && data === undefined);
  const showTaskListPane =
    isBoardMode ||
    isDesktopTaskLayout ||
    !selectedTask ||
    shouldPrioritizeRightPanel;
  const showTaskDocumentPane =
    !shouldPrioritizeRightPanel &&
    ((isDesktopTaskLayout && viewMode !== 'board') || Boolean(selectedTask));
  const clearFilters = useCallback(() => {
    setPills([]);
    setStatusFilter('all');
    setPriorityFilter('all');
    setAssigneeFilter('human');
    setMobileScope('all');
  }, []);
  const openReleases = useCallback(() => {
    router.push(APP_ROUTES.RELEASES);
  }, [router]);
  const showTaskWorkbenchEmptyState =
    !isBoardMode && !isActiveListLoading && tasks.length === 0;
  const selectedTaskIndex = effectiveSelectedTaskId
    ? visibleTasks.findIndex(task => task.id === effectiveSelectedTaskId)
    : -1;
  const canSelectPrevious = selectedTaskIndex > 0;
  const canSelectNext =
    selectedTaskIndex !== -1 && selectedTaskIndex < visibleTasks.length - 1;
  const mobileScopeCounts = useMemo(
    () => ({
      all: tasks.length,
      open: tasks.filter(task => !isTaskClosed(task)).length,
      done: tasks.filter(isTaskClosed).length,
    }),
    [tasks]
  );
  const mobileTaskSections = useMemo(
    () => partitionTasksForMobile(mobileScopedTasks),
    [mobileScopedTasks]
  );

  const taskFilterCategories = useMemo(
    () => [
      {
        id: 'status',
        label: 'Status',
        iconName: 'Hash',
        options: TASK_STATUS_OPTIONS.map(([value, label]) => ({
          id: value,
          label,
          leadingVisual: <TaskStatusLeadingVisual status={value} />,
        })),
        selectedIds: statusFilter === 'all' ? [] : [statusFilter],
        onToggle: (value: string) =>
          setStatusFilter(current =>
            current === value ? 'all' : (value as TaskStatus)
          ),
        searchPlaceholder: 'Search statuses...',
      },
      {
        id: 'priority',
        label: 'Priority',
        iconName: 'AlertTriangle',
        options: TASK_PRIORITY_OPTIONS.map(([value, label]) => ({
          id: value,
          label,
          leadingVisual: <TaskPriorityLeadingVisual priority={value} />,
        })),
        selectedIds: priorityFilter === 'all' ? [] : [priorityFilter],
        onToggle: (value: string) =>
          setPriorityFilter(current =>
            current === value ? 'all' : (value as TaskPriority)
          ),
        searchPlaceholder: 'Search priorities...',
      },
      {
        id: 'assignee',
        label: 'Assignee',
        iconName: 'Users',
        options: TASK_ASSIGNEE_OPTIONS.map(([value, label]) => ({
          id: value,
          label,
          leadingVisual: (
            <TaskAssigneeLeadingVisual
              assigneeKind={value}
              artistName={artistName}
            />
          ),
        })),
        selectedIds: assigneeFilter === 'all' ? [] : [assigneeFilter],
        onToggle: (value: string) =>
          setAssigneeFilter(current =>
            current === value ? 'all' : (value as TaskAssigneeKind)
          ),
        searchPlaceholder: 'Search assignees...',
      },
    ],
    [artistName, assigneeFilter, priorityFilter, statusFilter]
  );
  const selectedTaskEditorId = selectedTask?.id ?? null;
  const selectedTaskEditorTitle = selectedTask?.title ?? '';
  const selectedTaskEditorDescription = selectedTask?.description ?? '';
  const selectedTaskEditorContent = useMemo(
    () =>
      readTaskDescriptionContent(
        selectedTask?.metadata,
        selectedTaskEditorDescription
      ),
    [selectedTask?.metadata, selectedTaskEditorDescription]
  );

  useEffect(() => {
    if (
      selectedTaskEditorId &&
      selectedTaskEditorId === editorTaskId &&
      selectedTask?.mutationVersion !== undefined &&
      selectedTask.mutationVersion >
        (editorExpectedMutationVersionRef.current ?? 0)
    ) {
      if (editorSaveStatus === 'idle' || editorSaveStatus === 'saved') {
        editorExpectedMutationVersionRef.current = selectedTask.mutationVersion;
        setEditorTitle(selectedTaskEditorTitle);
        setEditorDescription(selectedTaskEditorDescription);
        setEditorDescriptionContent(selectedTaskEditorContent);
        setEditorSaveStatus('idle');
      } else {
        setEditorSaveStatus('conflict');
      }
    }
  }, [
    editorSaveStatus,
    editorTaskId,
    selectedTask?.mutationVersion,
    selectedTaskEditorContent,
    selectedTaskEditorDescription,
    selectedTaskEditorId,
    selectedTaskEditorTitle,
  ]);

  useEffect(() => {
    if (selectedTaskEditorId === editorTaskId) return;
    editorSaveRequestRef.current += 1;
    if (!selectedTaskEditorId) {
      setEditorTitle('');
      setEditorDescription('');
      setEditorDescriptionContent(emptyRichTextDocument);
      setEditorSaveStatus('idle');
      setEditorTaskId(null);
      editorExpectedMutationVersionRef.current = null;
      editorRevisionRef.current = 0;
      return;
    }

    setEditorTitle(selectedTaskEditorTitle);
    setEditorDescription(selectedTaskEditorDescription);
    setEditorDescriptionContent(selectedTaskEditorContent);
    setEditorSaveStatus('idle');
    setEditorTaskId(selectedTaskEditorId);
    editorExpectedMutationVersionRef.current =
      selectedTask?.mutationVersion ?? null;
    editorRevisionRef.current = 0;
  }, [
    editorTaskId,
    selectedTaskEditorContent,
    selectedTaskEditorDescription,
    selectedTaskEditorId,
    selectedTaskEditorTitle,
    selectedTask?.mutationVersion,
  ]);

  const openReleaseSidebar = useCallback((task: TaskView) => {
    if (task.releaseId) {
      setSelectedReleaseId(task.releaseId);
    }
  }, []);

  const openTaskDocument = useCallback(
    (task: TaskView) => {
      if (
        selectedTaskEditorId &&
        task.id !== selectedTaskEditorId &&
        editorSaveStatus !== 'idle' &&
        editorSaveStatus !== 'saved'
      ) {
        toast.error('Wait for this task to save before opening another task.');
        return;
      }
      setHeaderMode(current => (current === 'create' ? 'default' : current));
      if (!canShowTaskDocumentAlongsideReleaseSidebar) {
        setSelectedReleaseId(null);
      }
      setSelectedTaskId(task.id);
    },
    [
      canShowTaskDocumentAlongsideReleaseSidebar,
      editorSaveStatus,
      selectedTaskEditorId,
    ]
  );

  const closeTaskDocument = useCallback(() => {
    if (editorSaveStatus !== 'idle' && editorSaveStatus !== 'saved') {
      toast.error('Wait for this task to save before closing it.');
      return;
    }
    setSelectedTaskId(null);
  }, [editorSaveStatus]);

  const handleGenerateTaskPitch = useCallback(
    (task: TaskView) => {
      if (!task.releaseId || !task.releaseTitle)
        return void toast.error('Link a release to generate its pitch.');

      openChatWithPrompt(
        buildTaskPitchChatPrompt({
          releaseId: task.releaseId,
          releaseTitle: task.releaseTitle,
          taskTitle: task.title,
          taskCategory: task.category,
        }),
        router
      );
    },
    [router]
  );

  const {
    getTaskContextMenuItems,
    getTaskDetailMenuItems,
    getTaskOverflowMenuItems,
    updateTaskField,
  } = useTaskActions({
    artistName,
    onGeneratePitch: handleGenerateTaskPitch,
    onRequestDelete: setTaskPendingDelete,
    openReleaseSidebar,
    openTaskDocument,
    updateTask,
    getExpectedMutationVersion: useCallback(
      (taskId: string) =>
        taskId === editorTaskId
          ? (editorExpectedMutationVersionRef.current ?? undefined)
          : undefined,
      [editorTaskId]
    ),
    onMutationAcknowledged: useCallback((taskId: string, task: TaskView) => {
      if (taskId === latestSelectedTaskIdRef.current) {
        editorExpectedMutationVersionRef.current = task.mutationVersion ?? null;
      }
    }, []),
  });
  const handleMoveTask = useCallback(
    (input: MoveTaskInput) => {
      moveTask(input, {
        onError: () => {
          toast.error("Couldn't move task");
        },
      });
    },
    [moveTask]
  );

  // Close release sidebar when the active task changes — the sidebar is only
  // useful alongside the task that owns the release.
  useEffect(() => {
    setSelectedReleaseId(null);
  }, [effectiveSelectedTaskId]);

  useEffect(() => {
    if (!selectedReleaseId || canShowTaskDocumentAlongsideReleaseSidebar) {
      return;
    }

    setHeaderMode(current => (current === 'create' ? 'default' : current));
  }, [canShowTaskDocumentAlongsideReleaseSidebar, selectedReleaseId]);

  useEffect(() => {
    if (isBoardMode) {
      return;
    }

    if (isLoading) {
      return;
    }

    if (tasks.length === 0) {
      if (
        selectedTaskId !== null &&
        (editorSaveStatus === 'idle' || editorSaveStatus === 'saved')
      ) {
        setSelectedTaskId(null);
      }
      return;
    }

    const hasVisibleSelection = visibleTasks.some(
      task => task.id === selectedTaskId
    );
    if (selectedTaskId === null) {
      return;
    }

    if (
      !hasVisibleSelection &&
      (editorSaveStatus === 'idle' || editorSaveStatus === 'saved')
    ) {
      setSelectedTaskId(null);
    }
  }, [
    editorSaveStatus,
    isBoardMode,
    isLoading,
    selectedTaskId,
    tasks,
    visibleTasks,
  ]);

  const selectTaskByIndex = useCallback(
    (index: number) => {
      const nextTask = visibleTasks[index];
      if (!nextTask) {
        return;
      }

      openTaskDocument(nextTask);
    },
    [openTaskDocument, visibleTasks]
  );

  const selectPreviousTask = useCallback(() => {
    if (!canSelectPrevious) {
      return;
    }

    selectTaskByIndex(selectedTaskIndex - 1);
  }, [canSelectPrevious, selectTaskByIndex, selectedTaskIndex]);

  const selectNextTask = useCallback(() => {
    if (!canSelectNext) {
      return;
    }

    selectTaskByIndex(selectedTaskIndex + 1);
  }, [canSelectNext, selectTaskByIndex, selectedTaskIndex]);

  useEffect(() => {
    latestSelectedTaskIdRef.current = selectedTaskEditorId;
  }, [selectedTaskEditorId]);

  useEffect(() => {
    if (!selectedTaskEditorId || editorTaskId !== selectedTaskEditorId) {
      return;
    }

    const nextTitle = editorTitle.trim();
    const nextDescription = editorDescription.trim();
    const currentDescription = selectedTaskEditorDescription;
    const contentChanged =
      JSON.stringify(editorDescriptionContent) !==
      JSON.stringify(selectedTaskEditorContent);
    const hasChanges =
      nextTitle !== selectedTaskEditorTitle ||
      nextDescription !== currentDescription ||
      contentChanged;

    if (!hasChanges) {
      // Editor initialization and reverted drafts can emit updates without a
      // change to the saved document. Never clear an in-flight or stale save.
      if (
        editorSaveStatus === 'dirty' &&
        !editorSavingTaskIds.has(selectedTaskEditorId) &&
        editorExpectedMutationVersionRef.current ===
          (selectedTask?.mutationVersion ?? null)
      ) {
        setEditorSaveStatus('idle');
      }
      return;
    }

    if (
      !nextTitle ||
      editorSaveStatus !== 'dirty' ||
      editorSavingTaskIds.has(selectedTaskEditorId)
    ) {
      return;
    }

    const selectedTaskIdAtSchedule = selectedTaskEditorId;
    const revisionAtSchedule = editorRevisionRef.current;
    const requestAtSchedule = ++editorSaveRequestRef.current;

    const timeoutId = globalThis.setTimeout(() => {
      if (selectedTaskIdAtSchedule !== latestSelectedTaskIdRef.current) {
        return;
      }

      setEditorSaveStatus('saving');
      setEditorSavingTaskIds(current => {
        const next = new Set(current);
        next.add(selectedTaskIdAtSchedule);
        return next;
      });
      void updateTaskAsync({
        taskId: selectedTaskIdAtSchedule,
        data: {
          title: nextTitle,
          description: nextDescription || null,
          descriptionContent: editorDescriptionContent,
          expectedMutationVersion:
            editorExpectedMutationVersionRef.current ?? undefined,
        },
      }).then(
        savedTask => {
          if (savedTask?.mutationVersion !== undefined) {
            editorExpectedMutationVersionRef.current =
              savedTask.mutationVersion;
          }
          setEditorSavingTaskIds(current => {
            const next = new Set(current);
            next.delete(selectedTaskIdAtSchedule);
            return next;
          });
          if (
            latestSelectedTaskIdRef.current !== selectedTaskIdAtSchedule ||
            editorSaveRequestRef.current !== requestAtSchedule
          ) {
            return;
          }
          setEditorSaveStatus(
            editorRevisionRef.current === revisionAtSchedule ? 'saved' : 'dirty'
          );
        },
        () => {
          setEditorSavingTaskIds(current => {
            const next = new Set(current);
            next.delete(selectedTaskIdAtSchedule);
            return next;
          });
          if (
            latestSelectedTaskIdRef.current !== selectedTaskIdAtSchedule ||
            editorSaveRequestRef.current !== requestAtSchedule
          ) {
            return;
          }
          setEditorSaveStatus(
            editorRevisionRef.current === revisionAtSchedule ? 'error' : 'dirty'
          );
          toast.error("Couldn't update task");
        }
      );
    }, 450);

    return () => {
      globalThis.clearTimeout(timeoutId);
    };
  }, [
    editorDescription,
    editorDescriptionContent,
    editorSavingTaskIds,
    editorSaveStatus,
    editorTaskId,
    editorTitle,
    selectedTaskEditorDescription,
    selectedTaskEditorId,
    selectedTaskEditorContent,
    selectedTaskEditorTitle,
    selectedTask?.mutationVersion,
    updateTaskAsync,
  ]);

  const {
    flowRouteSuggestion,
    handleApproveAgentWork,
    handleRequestAgentChanges,
    handleRunWithJovie,
    handleUpdateAssignee,
    openCreateComposer,
  } = useTaskAssignmentFlow({
    updateTaskField,
    router,
    reviewAgentWorkMutation,
    editorTaskId,
    editorExpectedMutationVersionRef,
    latestSelectedTaskIdRef,
    meUserId,
    assigneeFilter,
    assigneeDirectory,
    setDraftAssignee,
    setDraftAssigneeExplicit,
    setHeaderMode,
    headerMode,
    draftAssigneeExplicit,
    draftTitle,
    draftAssignee,
    closeTaskDocument,
    selectedTask,
    selectTaskByIndex,
    visibleTasksLength: visibleTasks.length,
    selectNextTask,
    selectPreviousTask,
    assigneePickerOpen,
    draftAssigneePickerOpen,
    taskPendingDelete,
    setAssigneePickerOpen,
  });

  const closeReleaseSidebar = useCallback(() => setSelectedReleaseId(null), []);
  const releasePanelStatus = getReleasePanelStatus(selectedReleaseQuery);
  const refetchRelease = selectedReleaseQuery.refetch;
  const sidebarPanel = useMemo(() => {
    if (!selectedReleaseId) return null;
    return selectedRelease ? (
      <ReleaseSidebar
        release={selectedRelease}
        mode='admin'
        isOpen
        providerConfig={providerConfig}
        artistName={artistName}
        readOnly
        onClose={closeReleaseSidebar}
      />
    ) : (
      <TaskReleasePanelStatus
        status={releasePanelStatus}
        onClose={closeReleaseSidebar}
        onRetry={() => void Promise.resolve(refetchRelease()).catch(() => {})}
      />
    );
  }, [
    artistName,
    closeReleaseSidebar,
    refetchRelease,
    releasePanelStatus,
    selectedRelease,
    selectedReleaseId,
  ]);
  useRegisterRightPanel(sidebarPanel);

  const showAssigneeInListRows = assigneeFilter === 'all';
  const hideSelectedRowDue = showTaskDocumentPane && Boolean(selectedTask);

  const renderTaskCell = useCallback(
    (info: { row: { original: TaskView } }) => {
      const isRowSelected = info.row.original.id === effectiveSelectedTaskId;

      return (
        <TaskListRow
          task={info.row.original}
          onOpenRelease={openReleaseSidebar}
          artistName={artistName}
          isSelected={isRowSelected}
          showAssignee={showAssigneeInListRows}
          hideDue={hideSelectedRowDue && isRowSelected}
          actionSlot={
            <TaskRowActionMenu
              items={getTaskOverflowMenuItems(info.row.original)}
              selected={isRowSelected}
              visibility='hover'
            />
          }
        />
      );
    },
    [
      artistName,
      effectiveSelectedTaskId,
      getTaskOverflowMenuItems,
      openReleaseSidebar,
      showAssigneeInListRows,
      hideSelectedRowDue,
    ]
  );

  const columns = useMemo(
    () =>
      [
        columnHelper.accessor('taskNumber', {
          id: 'title',
          header: 'Tasks',
          size: 9999,
          cell: renderTaskCell,
          meta: {
            className: 'px-0',
            cellContentClassName:
              TASK_DATA_TABLE_MULTILINE_CELL_CONTENT_CLASSNAME,
          },
        }),
      ] as ColumnDef<TaskView, unknown>[],
    [renderTaskCell]
  );
  const handleCreateTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const rawTitle = draftTitle.trim();
    if (!rawTitle) {
      return;
    }

    const resolved = resolveQuickCaptureInput(
      rawTitle,
      assigneeDirectory,
      draftAssignee
    );
    const chosen = resolved.assignee;
    const createPayload = {
      title: resolved.title,
      ...(chosen.assigneeKind !== 'human' || chosen.assigneeUserId
        ? {
            assigneeKind: chosen.assigneeKind,
            ...(chosen.assigneeKind === 'human' && chosen.assigneeUserId
              ? { assigneeUserId: chosen.assigneeUserId }
              : {}),
            ...(chosen.assigneeKind === 'agent' && chosen.assigneeAgentId
              ? { assigneeAgentId: chosen.assigneeAgentId }
              : {}),
            ...(chosen.assigneeKind === 'contact' &&
            chosen.assigneeContactPersonId
              ? { assigneeContactPersonId: chosen.assigneeContactPersonId }
              : {}),
          }
        : {}),
    };

    try {
      await createTaskMutation.mutateAsync(createPayload);
      setDraftTitle('');
      setDraftAssigneeExplicit(false);
      startTransition(() => {
        setHeaderMode('default');
      });
    } catch {
      toast.error("Couldn't create task");
    }
  };

  let desktopTaskPane: React.ReactNode;
  if (
    isResolvingProfile ||
    (isBoardMode ? isActiveBoardLoading : isActiveListLoading)
  ) {
    desktopTaskPane = <TaskWorkspaceLoadingRows />;
  } else if (showTaskWorkbenchEmptyState) {
    desktopTaskPane = (
      <div className='flex h-full items-center justify-center px-6 py-6'>
        <div className='w-full max-w-[26rem] px-6 py-8'>
          <TaskEmptyState
            hasFilters={hasFilters}
            onClearFilters={clearFilters}
            onOpenComposer={() => setHeaderMode('create')}
            onOpenReleases={openReleases}
          />
        </div>
      </div>
    );
  } else if (isBoardMode) {
    desktopTaskPane = (
      <TaskBoard
        board={filteredBoardData}
        visibleStatuses={visibleBoardStatuses}
        isLoading={isActiveBoardLoading}
        artistName={artistName}
        selectedTaskId={effectiveSelectedTaskId}
        compactColumnLabels={Boolean(selectedTask)}
        onOpenTask={openTaskDocument}
        onCreateTask={() => setHeaderMode('create')}
        onMoveTask={handleMoveTask}
        getTaskContextMenuItems={getTaskOverflowMenuItems}
      />
    );
  } else if (isDesktopTaskLayout) {
    desktopTaskPane = (
      <TaskDataTable
        data={visibleTasks}
        columns={columns}
        isLoading={isActiveListLoading}
        getRowId={row => row.id}
        onRowClick={row => openTaskDocument(row)}
        isRowSelected={row => row.id === effectiveSelectedTaskId}
        getContextMenuItems={getTaskContextMenuItems}
        emptyState={
          <TaskEmptyState
            hasFilters={hasFilters}
            onClearFilters={clearFilters}
            onOpenComposer={() => setHeaderMode('create')}
            onOpenReleases={openReleases}
          />
        }
      />
    );
  } else {
    desktopTaskPane = null;
  }

  let mobileTaskContent: React.ReactNode;
  if (isResolvingProfile || isActiveListLoading) {
    mobileTaskContent = <TaskWorkspaceLoadingRows />;
  } else if (mobileScopedTasks.length === 0) {
    mobileTaskContent = (
      <div className='px-4 pt-6'>
        <TaskEmptyState
          hasFilters={hasFilters || mobileScope !== 'all'}
          onClearFilters={clearFilters}
          onOpenComposer={() => setHeaderMode('create')}
          onOpenReleases={openReleases}
        />
      </div>
    );
  } else if (mobileScope === 'all') {
    mobileTaskContent = (
      <>
        <MobileTaskSection
          title='Open'
          tasks={mobileTaskSections.activeTasks}
          selectedTaskId={selectedTaskId}
          artistName={artistName}
          onOpenTask={openTaskDocument}
          onOpenRelease={openReleaseSidebar}
          showAssignee={assigneeFilter === 'all'}
        />
        <MobileTaskSection
          title='Closed'
          tasks={mobileTaskSections.completedTasks}
          selectedTaskId={selectedTaskId}
          artistName={artistName}
          onOpenTask={openTaskDocument}
          onOpenRelease={openReleaseSidebar}
          showAssignee={assigneeFilter === 'all'}
        />
      </>
    );
  } else {
    mobileTaskContent = (
      <MobileTaskSection
        title={mobileScope === 'open' ? 'Open' : 'Closed'}
        tasks={mobileScopedTasks}
        selectedTaskId={selectedTaskId}
        artistName={artistName}
        onOpenTask={openTaskDocument}
        onOpenRelease={openReleaseSidebar}
        showAssignee={assigneeFilter === 'all'}
      />
    );
  }
  const activeIsError = isBoardMode ? isBoardError : isError;
  const refetchActiveTasks = isBoardMode ? refetchBoard : refetch;

  return (
    <>
      <NavigationDestinationReady
        destination='tasks'
        ready={
          !activeIsError &&
          !(isBoardMode ? isActiveBoardLoading : isActiveListLoading)
        }
      />
      <WorkspacePage
        frame='none'
        contentPadding='none'
        className='absolute inset-0 overflow-hidden'
        surfaceClassName='p-0'
        data-testid='tasks-workspace'
        toolbar={
          <TaskWorkspaceHeaderBar
            mode={headerMode}
            draftTitle={draftTitle}
            taskCount={
              isBoardMode ? visibleBoardTaskCount : visibleTasks.length
            }
            subviews={taskSubviewOptions}
            activeSubview={activeTaskSubview}
            onSubviewChange={setTaskSubview}
            onDraftTitleChange={setDraftTitle}
            onDraftKeyDown={event => {
              if (event.key === 'Tab' && flowRouteSuggestion) {
                event.preventDefault();
                setDraftAssignee(flowRouteSuggestion.assignee);
                setDraftAssigneeExplicit(true);
              }
            }}
            createControls={
              <div className='flex shrink-0 items-center gap-1.5'>
                <TaskAssigneePicker
                  open={draftAssigneePickerOpen}
                  onOpenChange={setDraftAssigneePickerOpen}
                  value={draftAssignee}
                  directory={assigneeDirectory}
                  onSelect={selection => {
                    setDraftAssignee(selection);
                    setDraftAssigneeExplicit(true);
                  }}
                  trigger={
                    <button
                      type='button'
                      aria-label={`Assign New Task: ${draftAssignee.label ?? (draftAssignee.assigneeKind === 'jovie' ? 'Jovie' : 'Me')}`}
                      className='press relative inline-flex h-7 items-center gap-1.5 rounded-full border border-subtle bg-surface-1 px-2 text-xs text-secondary-token transition-colors before:absolute before:h-10 before:min-w-10 before:content-[""] hover:bg-surface-2 hover:text-primary-token'
                    >
                      <TaskAssigneeInline
                        assigneeKind={draftAssignee.assigneeKind}
                        artistName={artistName}
                        assigneeName={draftAssignee.label}
                        assigneeRole={draftAssignee.roleLabel}
                        withChevron
                      />
                    </button>
                  }
                />
                {flowRouteSuggestion ? (
                  <button
                    type='button'
                    data-testid='task-flow-route-suggestion'
                    onClick={() => {
                      setDraftAssignee(flowRouteSuggestion.assignee);
                      setDraftAssigneeExplicit(true);
                    }}
                    className='press relative hidden h-7 items-center gap-1 rounded-full border border-subtle bg-surface-1 px-2 text-3xs text-secondary-token transition-colors before:absolute before:h-10 before:min-w-10 before:content-[""] hover:bg-surface-2 hover:text-primary-token sm:inline-flex'
                    title='Press Tab to accept suggested assignee'
                  >
                    <Sparkles className='h-3 w-3 text-accent-blue' />
                    <span>Tab · {flowRouteSuggestion.label}</span>
                  </button>
                ) : null}
              </div>
            }
            onCancelCreate={() => {
              setDraftTitle('');
              setDraftAssigneeExplicit(false);
              setHeaderMode('default');
            }}
            onSubmitCreate={handleCreateTask}
            createPending={createTaskMutation.isPending}
            filterCategories={taskFilterCategories}
            onClearFilters={clearFilters}
            onCreateTask={openCreateComposer}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            showCancelledColumn={showCancelledColumn}
            onShowCancelledColumnChange={setShowCancelledColumn}
            showTaskNavigation={
              !isBoardMode && isDesktopTaskLayout && Boolean(selectedTask)
            }
            canSelectPrevious={canSelectPrevious}
            canSelectNext={canSelectNext}
            onSelectPrevious={selectPreviousTask}
            onSelectNext={selectNextTask}
          />
        }
      >
        <section
          className={cn(
            'flex min-h-0 flex-1 flex-col gap-1 overflow-hidden pb-1'
          )}
          data-testid='tasks-content-panel'
        >
          {activeIsError ? (
            <TaskErrorState
              onRetry={() => {
                Promise.resolve(refetchActiveTasks()).catch(() => {});
              }}
            />
          ) : (
            <div
              className={cn(
                'grid min-h-0 min-w-0 flex-1 grid-cols-1 overflow-hidden',
                isBoardMode
                  ? selectedTask
                    ? 'lg:grid-cols-[minmax(0,1fr)_minmax(18rem,20rem)] xl:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]'
                    : 'lg:grid-cols-1'
                  : 'lg:grid-cols-[minmax(24rem,28rem)_minmax(0,1fr)]'
              )}
            >
              <div
                data-testid='task-list-pane'
                className={cn(
                  'min-h-0 min-w-0',
                  TASK_WORKSPACE_PANE_CLASSNAME,
                  viewMode !== 'board'
                    ? 'lg:border-r lg:border-[color-mix(in_oklab,var(--app-shell-border)_74%,transparent)]'
                    : !selectedTask && 'lg:col-span-1',
                  showTaskListPane ? 'block' : 'hidden',
                  !selectedTask && 'lg:max-w-none'
                )}
              >
                {desktopTaskPane ?? (
                  <div
                    className='flex h-full min-h-0 flex-col overflow-hidden'
                    data-testid='mobile-task-list'
                  >
                    <div className='flex items-center justify-between gap-3 px-4 pb-1 pt-3'>
                      <p className='text-xs text-secondary-token'>
                        {mobileScopeCounts.all} total tasks
                      </p>
                    </div>
                    <MobileTaskScopeTabs
                      scope={mobileScope}
                      counts={mobileScopeCounts}
                      onChange={setMobileScope}
                    />
                    <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6'>
                      {mobileTaskContent}
                    </div>
                  </div>
                )}
              </div>
              <div
                className={cn(
                  'min-h-0 min-w-0 overflow-hidden',
                  isBoardMode
                    ? 'lg:border-l lg:border-[color-mix(in_oklab,var(--app-shell-border)_74%,transparent)]'
                    : '',
                  TASK_WORKSPACE_PANE_CLASSNAME,
                  showTaskDocumentPane
                    ? isDesktopTaskLayout
                      ? 'hidden lg:flex'
                      : 'flex'
                    : 'hidden'
                )}
                data-testid='task-document-pane'
              >
                {selectedTask ? (
                  <TaskDocumentPanel
                    task={selectedTask}
                    title={
                      editorTaskId === selectedTask.id
                        ? editorTitle
                        : selectedTaskEditorTitle
                    }
                    description={
                      editorTaskId === selectedTask.id
                        ? editorDescription
                        : selectedTaskEditorDescription
                    }
                    descriptionContent={
                      editorTaskId === selectedTask.id
                        ? editorDescriptionContent
                        : selectedTaskEditorContent
                    }
                    saveStatus={editorSaveStatus}
                    onTitleChange={value => {
                      if (value === editorTitle) return;
                      editorRevisionRef.current += 1;
                      setEditorTitle(value);
                      setEditorSaveStatus('dirty');
                    }}
                    onDescriptionChange={change => {
                      if (
                        change.plainText === editorDescription &&
                        JSON.stringify(change.content) ===
                          JSON.stringify(editorDescriptionContent)
                      ) {
                        return;
                      }
                      editorRevisionRef.current += 1;
                      setEditorDescription(change.plainText);
                      setEditorDescriptionContent(change.content);
                      setEditorSaveStatus('dirty');
                    }}
                    onRetrySave={() => setEditorSaveStatus('dirty')}
                    onResolveConflict={() => {
                      setEditorTitle(selectedTaskEditorTitle);
                      setEditorDescription(selectedTaskEditorDescription);
                      setEditorDescriptionContent(selectedTaskEditorContent);
                      editorExpectedMutationVersionRef.current =
                        selectedTask.mutationVersion ?? null;
                      editorRevisionRef.current += 1;
                      setEditorSaveStatus('idle');
                    }}
                    onClose={closeTaskDocument}
                    onOpenRelease={openReleaseSidebar}
                    onUpdateStatus={(taskId, status) =>
                      updateTaskField(taskId, { status })
                    }
                    onUpdatePriority={(taskId, priority) =>
                      updateTaskField(taskId, { priority })
                    }
                    onUpdateAssignee={handleUpdateAssignee}
                    assigneeDirectory={assigneeDirectory}
                    assigneePickerOpen={assigneePickerOpen}
                    onAssigneePickerOpenChange={setAssigneePickerOpen}
                    onRunWithJovie={handleRunWithJovie}
                    onApproveAgentWork={handleApproveAgentWork}
                    onRequestAgentChanges={handleRequestAgentChanges}
                    reviewPending={reviewAgentWorkMutation.isPending}
                    actionItems={getTaskDetailMenuItems(selectedTask)}
                    artistName={artistName}
                    isDesktopLayout={isDesktopTaskLayout}
                    compactMetadata={isBoardMode}
                  />
                ) : (
                  <TaskDocumentPanel
                    task={null}
                    title=''
                    description=''
                    descriptionContent={emptyRichTextDocument}
                    saveStatus='idle'
                    onTitleChange={NOOP}
                    onDescriptionChange={NOOP}
                    onRetrySave={NOOP}
                    onResolveConflict={NOOP}
                    onClose={NOOP}
                    onOpenRelease={NOOP_TASK_OPEN}
                    onUpdateStatus={NOOP_TASK_STATUS_UPDATE}
                    onUpdatePriority={NOOP_TASK_PRIORITY_UPDATE}
                    onUpdateAssignee={NOOP_TASK_ASSIGNEE_UPDATE}
                    assigneeDirectory={assigneeDirectory}
                    assigneePickerOpen={false}
                    onAssigneePickerOpenChange={NOOP_ASSIGNEE_PICKER_OPEN}
                    onRunWithJovie={NOOP_TASK_OPEN}
                    onApproveAgentWork={NOOP_TASK_OPEN}
                    onRequestAgentChanges={NOOP_TASK_OPEN}
                    reviewPending={false}
                    actionItems={[]}
                    artistName={artistName}
                    isDesktopLayout={isDesktopTaskLayout}
                    compactMetadata={false}
                  />
                )}
              </div>
            </div>
          )}
        </section>
      </WorkspacePage>

      <ConfirmDialog
        open={taskPendingDelete !== null}
        onOpenChange={open => {
          if (!open) setTaskPendingDelete(null);
        }}
        title='Delete task?'
        description={
          taskPendingDelete
            ? `"${taskPendingDelete.title}" can't be recovered.`
            : ''
        }
        confirmLabel='Delete'
        variant='destructive'
        onConfirm={async () => {
          if (!taskPendingDelete) return;
          try {
            await deleteTaskAsync(taskPendingDelete.id);
            toast.success('Task deleted');
          } catch {
            toast.error("Couldn't delete task");
          }
        }}
      />
    </>
  );
}

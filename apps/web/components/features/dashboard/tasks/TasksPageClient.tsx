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
  Trash2,
  X,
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
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { providerConfig } from '@/app/app/(shell)/dashboard/releases/config';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import { NavigationDestinationReady } from '@/components/features/dashboard/NavigationDestinationReady';
import {
  TASK_DATA_TABLE_MULTILINE_CELL_CONTENT_CLASSNAME,
  TaskDataTable,
} from '@/components/features/dashboard/tasks/TaskDataTable';
import { TaskDescriptionHelper } from '@/components/features/dashboard/tasks/TaskDescriptionHelper';
import {
  PriorityBars,
  TaskLineRow,
  TaskLineRowBody,
} from '@/components/features/dashboard/tasks/TaskListRow';
import { TaskRowActionMenu } from '@/components/features/dashboard/tasks/TaskRowActionMenu';
import { toast } from '@/components/feedback';
import {
  HIDDEN_DIV_STYLES,
  useTextareaAutosize,
} from '@/components/jovie/hooks/useTextareaAutosize';
import { DatePicker } from '@/components/molecules/DatePicker';
import {
  TOOLBAR_MENU_CONTENT_CLASS,
  TOOLBAR_MENU_SEPARATOR_CLASS,
  ToolbarMenuChoiceItem,
} from '@/components/molecules/menus/ToolbarMenuPrimitives';
import type {
  RichTextEditorChange,
  RichTextEditorHandle,
} from '@/components/organisms/RichTextEditor';
import {
  LazyRichTextEditor,
  preloadRichTextEditor,
} from '@/components/organisms/RichTextEditor.lazy';
import {
  ShellListRowButton,
  TableEmptyState,
} from '@/components/organisms/table';
import {
  isFormElement,
  resolveTableNavAction,
  type TableNavAction,
} from '@/components/organisms/table/utils/tableKeyMap';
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
import {
  useCreateTaskMutation,
  useDeleteTaskMutation,
  useMoveTaskMutation,
  useUpdateTaskMutation,
} from '@/lib/queries/useTaskMutations';
import {
  useTaskBoardQuery,
  useTaskQuery,
  useTasksQuery,
} from '@/lib/queries/useTasksQuery';
import { DEFAULT_RELEASE_TASK_TEMPLATE } from '@/lib/release-tasks/default-template';
import {
  emptyRichTextDocument,
  type RichTextDocument,
} from '@/lib/rich-text/document';
import {
  buildTaskPitchChatPrompt,
  isPitchRelatedText,
} from '@/lib/services/pitch/targets';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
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
  TaskAssigneeKind,
  TaskFilters,
  TaskPriority,
  TaskStatus,
  TaskView,
} from '@/lib/tasks/types';
import { getAccentCssVars } from '@/lib/ui/accent-palette';
import { cn } from '@/lib/utils';
import { TaskBoard } from './TaskBoard';
import { TaskReleasePanel, TaskReleasePanelStatus } from './TaskReleasePanel';
import { TaskWorkspaceHeaderBar } from './TaskWorkspaceHeaderBar';
import { TaskWorkspaceLoadingRows } from './TaskWorkspaceLoadingRows';
import {
  buildTaskActionMenuItems,
  REOPENED_TASK_STATUS,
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
  getTaskWhenLabel,
  isTaskClosed,
  TASK_STATUS_LABEL_CLASSNAME,
} from './task-presentation';

const columnHelper = createColumnHelper<TaskView>();

function shouldIgnoreTaskShortcut(event: KeyboardEvent): boolean {
  return (
    event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey
  );
}

function isTaskRowNavigationAction(
  action: TableNavAction
): action is 'next' | 'prev' {
  return action === 'next' || action === 'prev';
}

const TASK_WORKSPACE_PANE_CLASSNAME = 'min-h-0 overflow-hidden';
const TASK_VIEW_MODES: Array<'board' | 'list'> = ['board', 'list'];

type TaskEditorSaveStatus =
  | 'idle'
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'conflict'
  | 'error';

interface TaskSections {
  /** Open tasks the artist owns. */
  readonly yours: TaskView[];
  /** Open tasks Jovie owns. */
  readonly jovie: TaskView[];
  readonly done: TaskView[];
}

function partitionTasksIntoSections(
  tasks: ReadonlyArray<TaskView>
): TaskSections {
  const sections: TaskSections = { yours: [], jovie: [], done: [] };
  for (const task of tasks) {
    if (isTaskClosed(task)) sections.done.push(task);
    else if (task.assigneeKind === 'jovie') sections.jovie.push(task);
    else sections.yours.push(task);
  }
  return sections;
}

/** Display order of the list, which keyboard navigation follows. */
function flattenTaskSections(
  sections: TaskSections,
  showDone: boolean
): TaskView[] {
  return [
    ...sections.yours,
    ...sections.jovie,
    ...(showDone ? sections.done : []),
  ];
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

/** Late enough to stay clear of hydration and first paint. */
const EDITOR_PRELOAD_DELAY_MS = 2_000;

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
  withChevron = false,
  compact = false,
}: Readonly<{
  assigneeKind: TaskAssigneeKind;
  artistName?: string | null;
  withChevron?: boolean;
  compact?: boolean;
}>) {
  const meta = getTaskAssigneeVisual(assigneeKind, artistName);
  const accent = getAccentCssVars(meta.accent);

  return (
    <span
      className='inline-flex items-center gap-2 text-secondary-token'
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
      {compact ? (
        <span className='sr-only'>{meta.label}</span>
      ) : (
        <span className='font-semibold text-secondary-token'>{meta.label}</span>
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

function TaskPriorityLeadingVisual({
  priority,
}: Readonly<{
  priority: TaskPriority;
}>) {
  const visual = getTaskPriorityVisual(priority);
  const accent = getAccentCssVars(visual.accent);

  return (
    <span
      className='inline-flex h-4 w-4 items-center justify-center'
      aria-hidden='true'
    >
      <PriorityBars bars={visual.bars} accentColor={accent.solid} />
    </span>
  );
}

function TaskAssigneeLeadingVisual({
  assigneeKind,
  artistName,
}: Readonly<{
  assigneeKind: TaskAssigneeKind;
  artistName?: string | null;
}>) {
  const meta = getTaskAssigneeVisual(assigneeKind, artistName);

  return <UserAvatar name={meta.avatarName} size='xs' />;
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
        '-mx-2 relative inline-flex h-7 min-w-0 items-center rounded-full px-2 text-secondary-token transition-[background-color,color] duration-subtle before:absolute before:left-1/2 before:top-1/2 before:h-11 before:min-w-11 before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""] hover:bg-[color-mix(in_oklab,var(--linear-bg-surface-1)_70%,transparent)] hover:text-primary-token data-[state=open]:bg-[color-mix(in_oklab,var(--linear-bg-surface-1)_82%,transparent)] data-[state=open]:text-primary-token sm:before:h-7 sm:before:min-w-0',
        className
      )}
      {...props}
    >
      <span className='sr-only'>{ariaLabel}</span> {children}
    </button>
  );
});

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

function TaskPanelProperty({
  label,
  children,
}: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div className='flex min-h-8 min-w-0 items-center justify-between gap-3'>
      <dt className='shrink-0 text-xs text-tertiary-token'>{label}</dt>
      <dd className='flex min-w-0 items-center justify-end text-xs text-secondary-token'>
        {children}
      </dd>
    </div>
  );
}

function toDatePickerValue(dueAt: Date | null): string {
  if (!dueAt) return '';
  const due = new Date(dueAt);
  if (!Number.isFinite(due.getTime())) return '';
  const month = String(due.getMonth() + 1).padStart(2, '0');
  const day = String(due.getDate()).padStart(2, '0');
  return `${due.getFullYear()}-${month}-${day}`;
}

function fromDatePickerValue(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function TaskReleaseReference({
  task,
  artworkUrl,
  onOpenRelease,
}: Readonly<{
  task: TaskView;
  artworkUrl?: string | null;
  onOpenRelease: (task: TaskView) => void;
}>) {
  return (
    <button
      type='button'
      onClick={() => onOpenRelease(task)}
      aria-label={`Open Release ${task.releaseTitle ?? ''}`.trim()}
      className='flex w-full min-w-0 items-center gap-3 rounded-xl text-left transition-colors duration-subtle hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
    >
      <ReleaseArtworkThumb
        src={artworkUrl}
        alt={task.releaseTitle ?? 'Release'}
        size={44}
        className='shrink-0'
      />
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-app text-primary-token'>
          {task.releaseTitle}
        </span>
        <span className='block truncate text-3xs text-tertiary-token'>
          Release
        </span>
      </span>
    </button>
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
  onUpdateDue,
  actionItems,
  artistName,
  releaseArtworkUrl,
  isDesktopLayout,
}: Readonly<{
  task: TaskView;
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
  onUpdateAssignee: (taskId: string, assigneeKind: TaskAssigneeKind) => void;
  onUpdateDue: (taskId: string, dueAt: Date | null) => void;
  actionItems: ReturnType<typeof buildTaskActionMenuItems>;
  artistName?: string | null;
  releaseArtworkUrl?: string | null;
  isDesktopLayout: boolean;
}>) {
  const descriptionEditorRef = useRef<RichTextEditorHandle>(null);
  const [descriptionHelperDismissed, setDescriptionHelperDismissed] =
    useState(false);
  const metadataDescriptionHelper = readTaskDescriptionHelper(task.metadata);
  const descriptionHelper =
    metadataDescriptionHelper ??
    (task.releaseId
      ? findTemplateDescriptionHelper(task.title, task.category)
      : null);
  const showDescriptionHelper = Boolean(
    descriptionHelper &&
      description.trim() === '' &&
      !descriptionHelperDismissed
  );

  useEffect(() => {
    setDescriptionHelperDismissed(false);
  }, [task.id]);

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

  const hasRelease = Boolean(task.releaseId && task.releaseTitle);
  const isClosed = isTaskClosed(task);
  const whenLabel = isClosed ? null : getTaskWhenLabel(task.dueAt);

  return (
    <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
      {isDesktopLayout ? null : (
        <div className='flex shrink-0 items-center px-2 pt-2'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={onClose}
            aria-label='Back To Task List'
          >
            <ArrowLeft className='h-4 w-4' aria-hidden='true' />
            Back
          </Button>
        </div>
      )}
      <div
        className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
        data-testid='task-document-scroll-region'
      >
        <div className='mx-auto flex w-full max-w-xl flex-col gap-5 px-5 pb-8 pt-4'>
          <div className='flex min-w-0 items-center gap-2'>
            <div className='flex min-w-0 flex-1 items-center gap-2 text-3xs text-tertiary-token'>
              <TaskMetaMenuNumber
                task={task}
                onOpenRelease={onOpenRelease}
                onUpdateStatus={status => onUpdateStatus(task.id, status)}
                onUpdatePriority={priority =>
                  onUpdatePriority(task.id, priority)
                }
                onUpdateAssignee={assigneeKind =>
                  onUpdateAssignee(task.id, assigneeKind)
                }
              />
              {whenLabel ? (
                <span data-testid='task-panel-when'>{whenLabel}</span>
              ) : null}
            </div>
            <TaskRowActionMenu items={actionItems} />
            {isDesktopLayout ? (
              <button
                type='button'
                onClick={onClose}
                aria-label='Close Task'
                className='relative inline-flex h-7 w-7 items-center justify-center rounded-full before:absolute before:left-1/2 before:top-1/2 before:size-10 before:-translate-x-1/2 before:-translate-y-1/2 text-tertiary-token transition-colors duration-subtle hover:bg-surface-2 hover:text-primary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              >
                <X className='h-4 w-4' aria-hidden='true' />
              </button>
            ) : null}
          </div>

          <TaskTitleEditor value={title} onChange={onTitleChange} />

          {hasRelease ? (
            <TaskReleaseReference
              task={task}
              artworkUrl={releaseArtworkUrl}
              onOpenRelease={onOpenRelease}
            />
          ) : null}

          <dl className='flex flex-col gap-0.5'>
            <TaskPanelProperty label='Status'>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <TaskMetaTrigger ariaLabel='Change Task Status'>
                    <TaskStageInline task={task} withChevron />
                  </TaskMetaTrigger>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align='end'
                  sideOffset={8}
                  data-menu-surface='toolbar'
                  className={TOOLBAR_MENU_CONTENT_CLASS}
                >
                  {TASK_STATUS_OPTIONS.map(([value, label]) => (
                    <ToolbarMenuChoiceItem
                      key={value}
                      active={task.status === value}
                      leadingVisual={<TaskStatusLeadingVisual status={value} />}
                      label={label}
                      onSelect={() => onUpdateStatus(task.id, value)}
                      disabled={task.status === value}
                    />
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </TaskPanelProperty>
            <TaskPanelProperty label='Priority'>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <TaskMetaTrigger ariaLabel='Change Task Priority'>
                    <TaskPriorityInline priority={task.priority} withChevron />
                  </TaskMetaTrigger>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align='end'
                  sideOffset={8}
                  data-menu-surface='toolbar'
                  className={TOOLBAR_MENU_CONTENT_CLASS}
                >
                  {TASK_PRIORITY_OPTIONS.map(([value, label]) => (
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
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </TaskPanelProperty>
            <TaskPanelProperty label='Assignee'>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <TaskMetaTrigger ariaLabel='Change Task Assignee'>
                    <TaskAssigneeInline
                      assigneeKind={task.assigneeKind}
                      artistName={artistName}
                      withChevron
                    />
                  </TaskMetaTrigger>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align='end'
                  sideOffset={8}
                  data-menu-surface='toolbar'
                  className={TOOLBAR_MENU_CONTENT_CLASS}
                >
                  {TASK_ASSIGNEE_OPTIONS.map(([value, label]) => (
                    <ToolbarMenuChoiceItem
                      key={value}
                      active={task.assigneeKind === value}
                      leadingVisual={
                        <span aria-hidden='true'>
                          <TaskAssigneeLeadingVisual
                            assigneeKind={value}
                            artistName={artistName}
                          />
                        </span>
                      }
                      label={label}
                      onSelect={() => onUpdateAssignee(task.id, value)}
                      disabled={task.assigneeKind === value}
                    />
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </TaskPanelProperty>
            <TaskPanelProperty label='Due'>
              <DatePicker
                id={`task-due-${task.id}`}
                value={toDatePickerValue(task.dueAt)}
                onChange={value =>
                  onUpdateDue(task.id, fromDatePickerValue(value))
                }
                placeholder='No date'
                className='h-7 w-auto border-transparent bg-transparent px-2 text-xs text-secondary-token hover:border-transparent hover:bg-surface-2'
              />
            </TaskPanelProperty>
          </dl>

          <div className='flex items-center gap-2'>
            <Button
              type='button'
              size='sm'
              onClick={() =>
                onUpdateStatus(
                  task.id,
                  isClosed ? REOPENED_TASK_STATUS : 'done'
                )
              }
            >
              {isClosed ? 'Reopen Task' : 'Mark Done'}
            </Button>
          </div>

          <div className='relative min-h-80'>
            <LazyRichTextEditor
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
              minHeight='20rem'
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
  jovieTaskCount,
  onClearFilters,
  onShowJovieTasks,
  onOpenComposer,
  onOpenReleases,
}: Readonly<{
  hasFilters: boolean;
  /** Tasks Jovie holds while the list is scoped to the artist's own. */
  jovieTaskCount: number;
  onClearFilters: () => void;
  onShowJovieTasks: () => void;
  onOpenComposer: () => void;
  onOpenReleases: () => void;
}>) {
  if (!hasFilters && jovieTaskCount > 0) {
    return (
      <TableEmptyState
        heading='Nothing Needs You Right Now'
        description={
          jovieTaskCount === 1
            ? 'Jovie has 1 task in hand.'
            : `Jovie has ${jovieTaskCount} tasks in hand.`
        }
        className='min-h-90'
        action={{ label: 'See Jovie Tasks', onClick: onShowJovieTasks }}
        secondaryAction={{ label: 'New Task', onClick: onOpenComposer }}
      />
    );
  }

  return (
    <TableEmptyState
      heading={
        hasFilters ? 'No tasks match your filters' : 'Your task list is empty'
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

function TaskSectionHeading({
  id,
  title,
  className,
}: Readonly<{ id?: string; title: string; className?: string }>) {
  return (
    <h2
      id={id}
      className={cn(
        'px-3 pb-1 pt-4 text-xs font-normal text-tertiary-token',
        className
      )}
    >
      {title}
    </h2>
  );
}

function TaskDoneToggle({
  count,
  expanded,
  onToggle,
  className,
}: Readonly<{
  count: number;
  expanded: boolean;
  onToggle: () => void;
  className?: string;
}>) {
  if (count === 0) return null;
  return (
    <button
      type='button'
      onClick={onToggle}
      aria-expanded={expanded}
      data-testid='task-done-toggle'
      className={cn(
        'mx-3 mt-5 rounded-md text-left text-xs text-tertiary-token transition-colors duration-subtle hover:text-secondary-token focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
    >
      {expanded ? 'Hide done' : `${count} done`}
    </button>
  );
}

function MobileTaskSection({
  title,
  tasks,
  selectedTaskId,
  onOpenTask,
  hideHeading = false,
}: Readonly<{
  title: string;
  tasks: ReadonlyArray<TaskView>;
  selectedTaskId: string | null;
  onOpenTask: (task: TaskView) => void;
  /** The done list sits under its own toggle line, which already names it. */
  hideHeading?: boolean;
}>) {
  const headingId = useId();
  if (tasks.length === 0) {
    return null;
  }

  return (
    <section
      className='px-2'
      {...(hideHeading
        ? { 'aria-label': title }
        : { 'aria-labelledby': headingId })}
    >
      {hideHeading ? null : <TaskSectionHeading id={headingId} title={title} />}
      <div className='flex flex-col'>
        {tasks.map(task => (
          <ShellListRowButton
            key={task.id}
            onClick={() => onOpenTask(task)}
            data-testid='mobile-task-row'
            isSelected={task.id === selectedTaskId}
            className='flex w-full items-center gap-3 px-3 py-2.5 text-left'
          >
            <TaskLineRowBody task={task} />
          </ShellListRowButton>
        ))}
      </div>
    </section>
  );
}

function useTaskActions({
  artistName,
  onGeneratePitch,
  onRequestDelete,
  openReleaseSidebar,
  openTaskDocument,
  updateTask,
  getExpectedMutationVersion,
  onMutationAcknowledged,
}: {
  artistName: string | null | undefined;
  onGeneratePitch: (task: TaskView) => void;
  onRequestDelete: (task: TaskView) => void;
  openReleaseSidebar: (task: TaskView) => void;
  openTaskDocument: (task: TaskView) => void;
  updateTask: (
    params: {
      taskId: string;
      data: Partial<
        Pick<TaskView, 'status' | 'priority' | 'assigneeKind' | 'dueAt'>
      > & {
        readonly expectedMutationVersion?: number;
      };
    },
    opts: { onError: () => void; onSuccess?: (task: TaskView) => void }
  ) => void;
  getExpectedMutationVersion: (taskId: string) => number | undefined;
  onMutationAcknowledged: (taskId: string, task: TaskView) => void;
}) {
  const updateTaskField = useCallback(
    (
      taskId: string,
      data: Partial<
        Pick<TaskView, 'status' | 'priority' | 'assigneeKind' | 'dueAt'>
      >
    ) => {
      updateTask(
        {
          taskId,
          data: {
            ...data,
            expectedMutationVersion: getExpectedMutationVersion(taskId),
          },
        },
        {
          onError: () => toast.error("Couldn't update task"),
          onSuccess: task => onMutationAcknowledged(taskId, task),
        }
      );
    },
    [getExpectedMutationVersion, onMutationAcknowledged, updateTask]
  );

  const handleDeleteTask = useCallback(
    (task: TaskView) => {
      onRequestDelete(task);
    },
    [onRequestDelete]
  );

  const getTaskActionMenuItems = useCallback(
    (task: TaskView, surface: 'context' | 'overflow' | 'detail') => {
      const StageIcon = getTaskStageVisual(task.status, task.agentStatus).icon;

      return buildTaskActionMenuItems({
        task,
        surface,
        canGeneratePitch: Boolean(
          task.releaseId &&
            task.releaseTitle &&
            isPitchRelatedText(`${task.title} ${task.category ?? ''}`)
        ),
        handlers: {
          onOpenTask: openTaskDocument,
          onOpenRelease: openReleaseSidebar,
          onGeneratePitch,
          onRequestDelete: handleDeleteTask,
          onUpdateStatus: (taskId, status) =>
            updateTaskField(taskId, { status }),
          onUpdatePriority: (taskId, priority) =>
            updateTaskField(taskId, { priority }),
          onUpdateAssignee: (taskId, assigneeKind) =>
            updateTaskField(taskId, { assigneeKind }),
        },
        visuals: {
          openTask: <FileText className='h-4 w-4' />,
          openRelease: <Layers className='h-4 w-4' />,
          generatePitch: <Sparkles className='h-4 w-4' />,
          deleteTask: <Trash2 className='h-4 w-4' />,
          status: status => {
            const StatusIcon =
              status === task.status
                ? StageIcon
                : getTaskStatusVisual(status).icon;
            return (
              <StatusIcon
                className={cn('h-4 w-4', status === 'done' && 'fill-current')}
              />
            );
          },
          priority: priority => (
            <TaskPriorityLeadingVisual priority={priority} />
          ),
          assignee: assigneeKind => (
            <span aria-hidden='true'>
              <TaskAssigneeLeadingVisual
                assigneeKind={assigneeKind}
                artistName={artistName}
              />
            </span>
          ),
        },
      });
    },
    [
      artistName,
      handleDeleteTask,
      onGeneratePitch,
      openReleaseSidebar,
      openTaskDocument,
      updateTaskField,
    ]
  );

  const getTaskContextMenuItems = useCallback(
    (task: TaskView) => getTaskActionMenuItems(task, 'context'),
    [getTaskActionMenuItems]
  );
  const getTaskOverflowMenuItems = useCallback(
    (task: TaskView) => getTaskActionMenuItems(task, 'overflow'),
    [getTaskActionMenuItems]
  );
  const getTaskDetailMenuItems = useCallback(
    (task: TaskView) => getTaskActionMenuItems(task, 'detail'),
    [getTaskActionMenuItems]
  );

  return {
    getTaskContextMenuItems,
    getTaskDetailMenuItems,
    getTaskOverflowMenuItems,
    updateTaskField,
  };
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
  >('all');
  const [showDoneTasks, setShowDoneTasks] = useState(false);
  const [showCancelledColumn, setShowCancelledColumn] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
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

  // Warm the editor once the page has settled so opening a task stays instant.
  useEffect(() => {
    const timer = globalThis.setTimeout(() => {
      void preloadRichTextEditor();
    }, EDITOR_PRELOAD_DELAY_MS);
    return () => globalThis.clearTimeout(timer);
  }, []);

  const createTaskMutation = useCreateTaskMutation();
  const deleteTaskMutation = useDeleteTaskMutation();
  const updateTaskMutation = useUpdateTaskMutation();
  const moveTaskMutation = useMoveTaskMutation();
  const { mutateAsync: deleteTaskAsync } = deleteTaskMutation;
  const { mutate: updateTask, mutateAsync: updateTaskAsync } =
    updateTaskMutation;
  const { mutate: moveTask } = moveTaskMutation;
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
        const filteredTasks = column.tasks.filter(
          task => task.assigneeKind === assigneeFilter
        );

        return {
          ...column,
          tasks: filteredTasks,
          totalCount: filteredTasks.length,
          nextCursor: null,
        };
      }),
    };
  }, [assigneeFilter, boardData]);
  const taskSubviewBaseTasks = data?.tasks ?? boardTasks;
  const tasks = useMemo(() => {
    const filtered =
      assigneeFilter === 'all'
        ? taskSubviewBaseTasks
        : taskSubviewBaseTasks.filter(
            task => task.assigneeKind === assigneeFilter
          );

    return [...filtered].sort(compareTasksByBoardOrder);
  }, [assigneeFilter, taskSubviewBaseTasks]);
  const taskSections = useMemo(
    () => partitionTasksIntoSections(tasks),
    [tasks]
  );
  const jovieTaskCount = useMemo(
    () =>
      assigneeFilter === 'human'
        ? taskSubviewBaseTasks.filter(task => task.assigneeKind === 'jovie')
            .length
        : 0,
    [assigneeFilter, taskSubviewBaseTasks]
  );
  const showJovieTasks = useCallback(() => {
    setAssigneeFilter('jovie');
  }, []);
  const visibleTasks = useMemo(
    () => flattenTaskSections(taskSections, showDoneTasks),
    [showDoneTasks, taskSections]
  );
  const openTaskCount = taskSections.yours.length + taskSections.jovie.length;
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
    assigneeFilter !== 'all';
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
    !shouldPrioritizeRightPanel && Boolean(selectedTask);
  const clearFilters = useCallback(() => {
    setPills([]);
    setStatusFilter('all');
    setPriorityFilter('all');
    setAssigneeFilter('all');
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
  const toggleDoneTasks = useCallback(() => {
    setShowDoneTasks(current => !current);
  }, []);
  const selectedTaskReleaseQuery = useReleaseEntityQuery(
    profileId ?? '',
    selectedTask?.releaseId ?? ''
  );
  const selectedTaskArtworkUrl =
    selectedTask?.releaseId &&
    selectedTaskReleaseQuery.data?.id === selectedTask.releaseId
      ? (selectedTaskReleaseQuery.data.artworkUrl ?? null)
      : null;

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

    // Every task in scope counts, so a task marked done keeps its panel open
    // after it moves into the collapsed done list.
    const hasVisibleSelection = tasks.some(task => task.id === selectedTaskId);
    if (selectedTaskId === null) {
      return;
    }

    if (
      !hasVisibleSelection &&
      (editorSaveStatus === 'idle' || editorSaveStatus === 'saved')
    ) {
      setSelectedTaskId(null);
    }
  }, [editorSaveStatus, isBoardMode, isLoading, selectedTaskId, tasks]);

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

  const handleCloseShortcut = useCallback(
    (event: KeyboardEvent) => {
      if (isFormElement(event.target)) return;

      if (headerMode !== 'default') {
        event.preventDefault();
        setHeaderMode('default');
        return;
      }

      if (selectedTask) {
        event.preventDefault();
        closeTaskDocument();
      }
    },
    [closeTaskDocument, headerMode, selectedTask]
  );

  const handleRowNavigationShortcut = useCallback(
    (action: 'next' | 'prev', event: KeyboardEvent) => {
      event.preventDefault();

      if (!selectedTask) {
        selectTaskByIndex(action === 'next' ? 0 : visibleTasks.length - 1);
        return;
      }

      if (action === 'next') {
        selectNextTask();
        return;
      }

      selectPreviousTask();
    },
    [
      selectNextTask,
      selectPreviousTask,
      selectTaskByIndex,
      selectedTask,
      visibleTasks.length,
    ]
  );

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (shouldIgnoreTaskShortcut(event)) return;

      const action = resolveTableNavAction(event.key, event.target);
      if (action === 'close') {
        handleCloseShortcut(event);
        return;
      }

      if (isTaskRowNavigationAction(action)) {
        handleRowNavigationShortcut(action, event);
      }
    }

    globalThis.addEventListener('keydown', handleKeyDown);
    return () => {
      globalThis.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleCloseShortcut, handleRowNavigationShortcut]);

  const closeReleaseSidebar = useCallback(() => setSelectedReleaseId(null), []);
  const releasePanelStatus = getReleasePanelStatus(selectedReleaseQuery);
  const refetchRelease = selectedReleaseQuery.refetch;
  const sidebarPanel = useMemo(() => {
    if (!selectedReleaseId) return null;
    return selectedRelease ? (
      <TaskReleasePanel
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

  const renderTaskCell = useCallback(
    (info: { row: { original: TaskView } }) => {
      const isRowSelected = info.row.original.id === effectiveSelectedTaskId;

      return (
        <TaskLineRow
          task={info.row.original}
          isSelected={isRowSelected}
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
    [effectiveSelectedTaskId, getTaskOverflowMenuItems]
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

    const title = draftTitle.trim();
    if (!title) {
      return;
    }

    try {
      await createTaskMutation.mutateAsync({ title });
      setDraftTitle('');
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
            jovieTaskCount={jovieTaskCount}
            onClearFilters={clearFilters}
            onShowJovieTasks={showJovieTasks}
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
    const renderSectionTable = (sectionTasks: TaskView[]) => (
      <TaskDataTable
        data={sectionTasks}
        columns={columns}
        isLoading={false}
        getRowId={row => row.id}
        onRowClick={row => openTaskDocument(row)}
        isRowSelected={row => row.id === effectiveSelectedTaskId}
        getContextMenuItems={getTaskContextMenuItems}
        containerClassName='h-auto overflow-visible pb-0 pt-0'
      />
    );
    desktopTaskPane = (
      <div
        className='h-full overflow-y-auto overflow-x-hidden px-3 pb-6'
        data-testid='task-sections'
      >
        {taskSections.yours.length > 0 ? (
          <section
            aria-labelledby='task-section-heading-yours'
            data-testid='task-section-yours'
          >
            <TaskSectionHeading id='task-section-heading-yours' title='Yours' />
            {renderSectionTable(taskSections.yours)}
          </section>
        ) : null}
        {taskSections.jovie.length > 0 ? (
          <section
            aria-labelledby='task-section-heading-jovie'
            data-testid='task-section-jovie'
            className={taskSections.yours.length > 0 ? 'mt-4' : undefined}
          >
            <TaskSectionHeading
              id='task-section-heading-jovie'
              title='Jovie is doing'
            />
            {renderSectionTable(taskSections.jovie)}
          </section>
        ) : null}
        <TaskDoneToggle
          count={taskSections.done.length}
          expanded={showDoneTasks}
          onToggle={toggleDoneTasks}
          className={openTaskCount === 0 ? 'mt-4' : undefined}
        />
        {showDoneTasks && taskSections.done.length > 0 ? (
          <section
            aria-label='Done'
            data-testid='task-section-done'
            className='mt-1'
          >
            {renderSectionTable(taskSections.done)}
          </section>
        ) : null}
      </div>
    );
  } else {
    desktopTaskPane = null;
  }

  let mobileTaskContent: React.ReactNode;
  if (isResolvingProfile || isActiveListLoading) {
    mobileTaskContent = <TaskWorkspaceLoadingRows />;
  } else if (tasks.length === 0) {
    mobileTaskContent = (
      <div className='px-4 pt-6'>
        <TaskEmptyState
          hasFilters={hasFilters}
          jovieTaskCount={jovieTaskCount}
          onClearFilters={clearFilters}
          onShowJovieTasks={showJovieTasks}
          onOpenComposer={() => setHeaderMode('create')}
          onOpenReleases={openReleases}
        />
      </div>
    );
  } else {
    mobileTaskContent = (
      <>
        <MobileTaskSection
          title='Yours'
          tasks={taskSections.yours}
          selectedTaskId={selectedTaskId}
          onOpenTask={openTaskDocument}
        />
        <MobileTaskSection
          title='Jovie is doing'
          tasks={taskSections.jovie}
          selectedTaskId={selectedTaskId}
          onOpenTask={openTaskDocument}
        />
        <div className='px-2'>
          <TaskDoneToggle
            count={taskSections.done.length}
            expanded={showDoneTasks}
            onToggle={toggleDoneTasks}
          />
        </div>
        {showDoneTasks ? (
          <MobileTaskSection
            title='Done'
            hideHeading
            tasks={taskSections.done}
            selectedTaskId={selectedTaskId}
            onOpenTask={openTaskDocument}
          />
        ) : null}
      </>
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
        data-interactive-ready={isTaskLayoutReady}
        toolbar={
          <TaskWorkspaceHeaderBar
            mode={headerMode}
            draftTitle={draftTitle}
            taskCount={openTaskCount}
            onDraftTitleChange={setDraftTitle}
            onCancelCreate={() => {
              setDraftTitle('');
              setHeaderMode('default');
            }}
            onSubmitCreate={handleCreateTask}
            createPending={createTaskMutation.isPending}
            filterCategories={taskFilterCategories}
            onClearFilters={clearFilters}
            onCreateTask={() => setHeaderMode('create')}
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
                  : selectedTask && showTaskDocumentPane
                    ? 'lg:grid-cols-[minmax(0,1fr)_minmax(18rem,20rem)] xl:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]'
                    : 'lg:grid-cols-1'
              )}
            >
              <div
                data-testid='task-list-pane'
                className={cn(
                  'min-h-0 min-w-0',
                  TASK_WORKSPACE_PANE_CLASSNAME,
                  !selectedTask && 'lg:col-span-1',
                  showTaskListPane ? 'block' : 'hidden',
                  !selectedTask && 'lg:max-w-none'
                )}
              >
                {desktopTaskPane ?? (
                  <div
                    className='flex h-full min-h-0 flex-col overflow-hidden'
                    data-testid='mobile-task-list'
                  >
                    <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain pb-10'>
                      {mobileTaskContent}
                    </div>
                  </div>
                )}
              </div>
              <div
                className={cn(
                  'min-h-0 min-w-0 overflow-hidden',
                  TASK_WORKSPACE_PANE_CLASSNAME,
                  isDesktopTaskLayout && 'lg:p-2 lg:pl-0',
                  showTaskDocumentPane
                    ? isDesktopTaskLayout
                      ? 'hidden lg:flex'
                      : 'flex'
                    : 'hidden'
                )}
                data-testid='task-document-pane'
              >
                {selectedTask ? (
                  <div
                    className={cn(
                      'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
                      isDesktopTaskLayout &&
                        'rounded-2xl border border-subtle bg-surface-1 shadow-card'
                    )}
                    data-testid='task-floating-panel'
                  >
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
                      onUpdateAssignee={(taskId, assigneeKind) =>
                        updateTaskField(taskId, { assigneeKind })
                      }
                      onUpdateDue={(taskId, dueAt) =>
                        updateTaskField(taskId, { dueAt })
                      }
                      actionItems={getTaskDetailMenuItems(selectedTask)}
                      artistName={artistName}
                      releaseArtworkUrl={selectedTaskArtworkUrl}
                      isDesktopLayout={isDesktopTaskLayout}
                    />
                  </div>
                ) : null}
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

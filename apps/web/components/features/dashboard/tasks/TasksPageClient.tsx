'use client';

import { COPY_FALLBACKS } from '@/data/copyFallbacks';
// @coverage-via apps/web/tests/unit/dashboard/TasksPageClient.test.tsx

import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  type ComponentPropsWithoutRef,
  type FormEvent,
  forwardRef,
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
import { TaskDescriptionHelper } from '@/components/features/dashboard/tasks/TaskDescriptionHelper';
import {
  PriorityBars,
  TaskLineDensityContext,
} from '@/components/features/dashboard/tasks/TaskListRow';
import { TaskRowActionMenu } from '@/components/features/dashboard/tasks/TaskRowActionMenu';
import { TaskSectionedList } from '@/components/features/dashboard/tasks/TaskSectionedList';
import { toast } from '@/components/feedback';
import {
  HIDDEN_DIV_STYLES,
  useTextareaAutosize,
} from '@/components/jovie/hooks/useTextareaAutosize';
import type {
  RichTextEditorChange,
  RichTextEditorHandle,
} from '@/components/organisms/RichTextEditor';
import {
  LazyRichTextEditor,
  preloadRichTextEditor,
} from '@/components/organisms/RichTextEditor.lazy';
import { TableEmptyState } from '@/components/organisms/table';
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
  useTaskStatsQuery,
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
import {
  compareTasksByBoardOrder,
  getVisibleTaskBoardStatuses,
} from '@/lib/tasks/task-board';
import {
  readTaskDescriptionHelper,
  type TaskDescriptionHelperPayload,
} from '@/lib/tasks/task-description-helper';
import { readTaskDescriptionContent } from '@/lib/tasks/task-rich-text';
import {
  buildTaskSections,
  filterTasksByQuery,
  flattenTaskSections,
  formatTaskWhen,
  isTaskClosed,
  YOURS_VISIBLE_LIMIT,
} from '@/lib/tasks/task-sections';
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
import { TaskActivity } from './TaskActivity';
import { TaskBoard } from './TaskBoard';
import { TaskReleasePanel, TaskReleasePanelStatus } from './TaskReleasePanel';
import { TaskWorkspaceHeaderBar } from './TaskWorkspaceHeaderBar';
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
  TASK_STATUS_LABEL_CLASSNAME,
} from './task-presentation';
import { canFinish, useTaskCompletion } from './useTaskCompletion';
import { useTaskReleasePanel } from './useTaskReleasePanel';
import {
  TASK_DOCUMENT_TITLE_ID,
  useRegisterTaskSidebarIndex,
  useTaskSidebarIndexState,
} from './useTaskSidebarIndex';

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
      >
        {task.releaseId ? (
          <DropdownMenuItem onSelect={() => onOpenRelease(task)}>
            <Layers aria-hidden='true' /> Open Release
          </DropdownMenuItem>
        ) : null}
        {task.releaseId ? <DropdownMenuSeparator /> : null}
        <DropdownMenuRadioGroup aria-label='Status' value={task.status}>
          {TASK_STATUS_OPTIONS.map(([value, label]) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              textValue={label}
              onSelect={() => onUpdateStatus(value)}
              disabled={task.status === value}
            >
              <TaskStatusLeadingVisual status={value} />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup aria-label='Priority' value={task.priority}>
          {TASK_PRIORITY_OPTIONS.map(([value, label]) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              textValue={label}
              onSelect={() => onUpdatePriority(value)}
              disabled={task.priority === value}
            >
              <TaskPriorityLeadingVisual priority={value} />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup aria-label='Assignee' value={task.assigneeKind}>
          {TASK_ASSIGNEE_OPTIONS.map(([value, label]) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              textValue={label}
              onSelect={() => onUpdateAssignee(value)}
              disabled={task.assigneeKind === value}
            >
              <span aria-hidden='true'>
                <TaskAssigneeLeadingVisual assigneeKind={value} />
              </span>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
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

const AGENT_OUTPUT_PREVIEW_KEYS = [
  'summary',
  'preview',
  'text',
  'draft',
  'content',
  'body',
] as const;

/** The draft Jovie produced, so the panel shows what is being approved. */
function readAgentOutputPreview(
  agentOutput: Readonly<Record<string, unknown>> | null
): string | null {
  if (!agentOutput) return null;
  for (const key of AGENT_OUTPUT_PREVIEW_KEYS) {
    const value = agentOutput[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function getTaskPanelPrimaryAction(task: Readonly<TaskView>): {
  readonly label: string;
  readonly status: TaskStatus;
} {
  if (isTaskClosed(task)) return { label: 'Reopen Task', status: 'backlog' };
  if (task.agentStatus === 'awaiting_review') {
    return { label: 'Approve', status: 'done' };
  }
  return { label: 'Mark Done', status: 'done' };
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
  actionItems,
  artistName,
  compactMetadata = false,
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
  /** Back to the full list; absent while the list lives in the sidebar. */
  onClose?: () => void;
  onOpenRelease: (task: TaskView) => void;
  onUpdateStatus: (taskId: string, status: TaskStatus) => void;
  onUpdatePriority: (taskId: string, priority: TaskPriority) => void;
  onUpdateAssignee: (taskId: string, assigneeKind: TaskAssigneeKind) => void;
  actionItems: ReturnType<typeof buildTaskActionMenuItems>;
  artistName?: string | null;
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

  const hasRelease = Boolean(task.releaseId && task.releaseTitle);
  const whenLabel = isTaskClosed(task) ? null : formatTaskWhen(task.dueAt);
  const agentPreview = readAgentOutputPreview(task.agentOutput);
  const primaryAction = getTaskPanelPrimaryAction(task);

  return (
    <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
      <div
        className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
        data-testid='task-document-scroll-region'
      >
        <article
          aria-label={title || task.title}
          className='mx-auto flex w-full max-w-(--tasks-document-reading-width) flex-col gap-4 px-4 pb-24 pt-4 lg:px-8 lg:pt-8'
        >
          {onClose ? (
            <button
              type='button'
              onClick={onClose}
              className='-ml-2 relative inline-flex h-8 items-center gap-1.5 self-start rounded-full px-2 text-app text-secondary-token transition-colors before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 hover:text-primary-token'
            >
              <ArrowLeft className='h-4 w-4' aria-hidden='true' />
              Back
            </button>
          ) : null}
          <div className='flex min-w-0 items-start gap-3'>
            <div className='min-w-0 flex-1'>
              <TaskTitleEditor value={title} onChange={onTitleChange} />
            </div>
            <div className='flex shrink-0 items-center gap-1'>
              <Button
                type='button'
                size='sm'
                onClick={() => onUpdateStatus(task.id, primaryAction.status)}
              >
                {primaryAction.label}
              </Button>
              <TaskRowActionMenu items={actionItems} />
            </div>
          </div>

          <div
            className={cn(
              'flex items-center text-3xs text-secondary-token',
              compactMetadata
                ? 'flex-nowrap gap-1'
                : 'flex-wrap gap-x-2 gap-y-1'
            )}
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <TaskMetaTrigger ariaLabel='Change Task Assignee'>
                  <TaskAssigneeInline
                    assigneeKind={task.assigneeKind}
                    artistName={artistName}
                    withChevron
                    compact={compactMetadata}
                  />
                </TaskMetaTrigger>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align='start'
                sideOffset={8}
                data-menu-surface='toolbar'
              >
                <DropdownMenuRadioGroup
                  aria-label='Assignee'
                  value={task.assigneeKind}
                >
                  {TASK_ASSIGNEE_OPTIONS.map(([value, label]) => (
                    <DropdownMenuRadioItem
                      key={value}
                      value={value}
                      textValue={label}
                      onSelect={() => onUpdateAssignee(task.id, value)}
                      disabled={task.assigneeKind === value}
                    >
                      <span aria-hidden='true'>
                        <TaskAssigneeLeadingVisual
                          assigneeKind={value}
                          artistName={artistName}
                        />
                      </span>
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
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
              >
                <DropdownMenuRadioGroup aria-label='Status' value={task.status}>
                  {TASK_STATUS_OPTIONS.map(([value, label]) => (
                    <DropdownMenuRadioItem
                      key={value}
                      value={value}
                      textValue={label}
                      onSelect={() => onUpdateStatus(task.id, value)}
                      disabled={task.status === value}
                    >
                      <TaskStatusLeadingVisual status={value} />
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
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
              >
                <DropdownMenuRadioGroup
                  aria-label='Priority'
                  value={task.priority}
                >
                  {TASK_PRIORITY_OPTIONS.map(([value, label]) => (
                    <DropdownMenuRadioItem
                      key={value}
                      value={value}
                      textValue={label}
                      onSelect={() => onUpdatePriority(task.id, value)}
                      disabled={task.priority === value}
                    >
                      <TaskPriorityLeadingVisual priority={value} />
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {whenLabel ? <span>{whenLabel}</span> : null}
            {hasRelease ? (
              <button
                type='button'
                onClick={() => onOpenRelease(task)}
                className='inline-flex min-w-0 items-center gap-1 text-secondary-token transition-colors hover:text-primary-token'
              >
                <Layers className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
                <span className='truncate font-semibold'>
                  {task.releaseTitle}
                </span>
              </button>
            ) : null}
            <TaskMetaMenuNumber
              task={task}
              onOpenRelease={onOpenRelease}
              onUpdateStatus={status => onUpdateStatus(task.id, status)}
              onUpdatePriority={priority => onUpdatePriority(task.id, priority)}
              onUpdateAssignee={assigneeKind =>
                onUpdateAssignee(task.id, assigneeKind)
              }
            />
          </div>

          {agentPreview ? (
            <p
              className='whitespace-pre-wrap text-pretty text-base leading-7 text-primary-token'
              data-testid='task-panel-agent-preview'
            >
              {agentPreview}
            </p>
          ) : null}

          <div className='relative'>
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
              surface='page'
              minHeight='3rem'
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
                          : undefined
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
          <TaskActivity task={task} />
        </article>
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
  const { measuredHeight, containerRef, hiddenDivRef } = useTextareaAutosize({
    value,
    minHeight: 48,
    maxHeight: Number.POSITIVE_INFINITY,
    textareaRef,
  });

  return (
    <div ref={containerRef} className='relative min-w-0'>
      <textarea
        ref={textareaRef}
        id={TASK_DOCUMENT_TITLE_ID}
        value={value}
        rows={1}
        aria-label='Task Title'
        onChange={event => onChange(event.target.value)}
        placeholder={COPY_FALLBACKS.task}
        className='w-full resize-none rounded-md border-0 bg-transparent px-0 py-0 text-[1.75rem] font-semibold leading-[1.15] tracking-normal text-primary-token outline-none placeholder:text-[color-mix(in_oklab,var(--text-tertiary)_80%,transparent)] transition-colors duration-fast focus:outline-none! focus-visible:ring-0! focus:shadow-none! focus-visible:bg-[color-mix(in_oklab,var(--linear-border-focus)_16%,transparent)]'
        style={{
          height: measuredHeight,
          overflowY: 'hidden',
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
          fontWeight: 600,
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
            ? '1 task is assigned to Jovie.'
            : `${jovieTaskCount} tasks are assigned to Jovie.`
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

function reportCompletionFailure() {
  toast.error("Couldn't update task");
}
function useTaskActions({
  finish,
  artistName,
  onGeneratePitch,
  onRequestDelete,
  openReleaseSidebar,
  openTaskDocument,
  updateTask,
  getExpectedMutationVersion,
  onMutationAcknowledged,
}: {
  finish?: (id: string) => boolean;
  artistName: string | null | undefined;
  onGeneratePitch: (task: TaskView) => void;
  onRequestDelete: (task: TaskView) => void;
  openReleaseSidebar: (task: TaskView) => void;
  openTaskDocument: (task: TaskView) => void;
  updateTask: (
    params: {
      taskId: string;
      data: Partial<Pick<TaskView, 'status' | 'priority' | 'assigneeKind'>> & {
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
      data: Partial<Pick<TaskView, 'status' | 'priority' | 'assigneeKind'>>
    ) => {
      if (data.status === 'done' && finish?.(taskId)) return;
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
    [finish, getExpectedMutationVersion, onMutationAcknowledged, updateTask]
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
  const [headerMode, setHeaderMode] = useState<'default' | 'create'>('default');
  const [pills, setPills] = useState<FilterPill[]>([]);
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>(
    'all'
  );
  const [assigneeFilter, setAssigneeFilter] = useState<
    TaskAssigneeKind | 'all'
  >('all');
  const [showAllYours, setShowAllYours] = useState(false);
  const [openReleaseIds, setOpenReleaseIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [showDone, setShowDone] = useState(false);
  const [showCancelledColumn, setShowCancelledColumn] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [taskPendingDelete, setTaskPendingDelete] = useState<TaskView | null>(
    null
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const { selectedReleaseId, openReleasePanel, closeReleasePanel } =
    useTaskReleasePanel(selectedTaskId);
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
  const taskListScrollRef = useRef<HTMLDivElement>(null);
  const taskListScrollTopRef = useRef<number | null>(null);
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

  const createTaskMutation = useCreateTaskMutation(() => {
    toast.error("Couldn't create task");
  });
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
  // Remember only the id in this tab. A reload must get the row from the server.
  const recentTaskKey = `tasks:last-created:${profileId}`;
  const [recentTaskId, setRecentTaskId] = useState<string | null>(null);
  const [createdTask, setCreatedTask] = useState<TaskView | null>(null);
  useIsomorphicLayoutEffect(() => {
    try {
      setRecentTaskId(sessionStorage.getItem(recentTaskKey));
    } catch {
      setRecentTaskId(null);
    }
  }, [recentTaskKey]);

  const listedTasks = isBoardMode ? boardTasks : (data?.tasks ?? boardTasks);
  // A filter change can leave the previous query's rows on screen until refetch.
  const awaitingList =
    createdTask &&
    createdTask.creatorProfileId === profileId &&
    !listedTasks.some(task => task.id === createdTask.id);
  useEffect(() => {
    if (createdTask && !awaitingList) setCreatedTask(null);
  }, [awaitingList, createdTask]);
  const taskSubviewBaseTasks = useMemo(
    () =>
      awaitingList && createdTask ? [...listedTasks, createdTask] : listedTasks,
    [awaitingList, createdTask, listedTasks]
  );
  const tasks = useMemo(() => {
    const filtered =
      assigneeFilter === 'all'
        ? taskSubviewBaseTasks
        : taskSubviewBaseTasks.filter(
            task => task.assigneeKind === assigneeFilter
          );

    return [...filtered].sort(compareTasksByBoardOrder);
  }, [assigneeFilter, taskSubviewBaseTasks]);
  const jovieTaskCount = useMemo(
    () =>
      assigneeFilter === 'human'
        ? taskSubviewBaseTasks.filter(
            task => task.assigneeKind === 'jovie' && !isTaskClosed(task)
          ).length
        : 0,
    [assigneeFilter, taskSubviewBaseTasks]
  );
  const showJovieTasks = useCallback(() => {
    setAssigneeFilter('jovie');
  }, []);
  const { mutateAsync: writeCompletion } = useUpdateTaskMutation({
    optimistic: false,
  });
  const completion = useTaskCompletion(
    writeCompletion,
    reportCompletionFailure,
    tasks
  );
  const presentedTasks = useMemo(
    () =>
      completion
        .project(tasks)
        .filter(
          task =>
            task.creatorProfileId === profileId ||
            !completion.pending.has(task.id)
        ),
    [completion, tasks, profileId]
  );
  const taskSections = useMemo(() => {
    const sections = buildTaskSections(presentedTasks);
    if (showAllYours || !recentTaskId) return sections;
    const position = sections.yours.findIndex(task => task.id === recentTaskId);
    if (position < YOURS_VISIBLE_LIMIT) return sections;
    // Both list hosts and keyboard navigation consume the same eight rows.
    const yours = [...sections.yours];
    const [recent] = yours.splice(position, 1);
    yours.unshift(recent);
    return { ...sections, yours };
  }, [recentTaskId, showAllYours, presentedTasks]);
  const visibleTasks = useMemo(
    () =>
      flattenTaskSections(taskSections, {
        showAllYours,
        openReleaseIds,
        showDone,
      }),
    [openReleaseIds, showAllYours, showDone, taskSections]
  );
  const showAllYoursTasks = useCallback(() => setShowAllYours(true), []);
  const toggleDoneTasks = useCallback(
    () => setShowDone(current => !current),
    []
  );
  const toggleOlderRelease = useCallback((releaseId: string) => {
    setOpenReleaseIds(current => {
      const next = new Set(current);
      if (next.has(releaseId)) next.delete(releaseId);
      else next.add(releaseId);
      return next;
    });
  }, []);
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
  const artistName = resolveArtistName(selectedProfile);
  const hasFilters =
    pills.length > 0 ||
    statusFilter !== 'all' ||
    priorityFilter !== 'all' ||
    assigneeFilter !== 'all';
  const { data: stats } = useTaskStatsQuery(profileId);
  const openTaskCount =
    !hasFilters && stats
      ? stats.activeTodoCount
      : tasks.filter(
          task =>
            !isTaskClosed(task) &&
            (statusFilter === 'all' || task.status === statusFilter)
        ).length;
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
    isDesktopTaskLayout || !selectedTask || Boolean(selectedReleaseId);
  const isTaskDocumentOpen =
    !isBoardMode &&
    isDesktopTaskLayout &&
    Boolean(selectedTask) &&
    !selectedReleaseId;
  const taskIndex = useTaskSidebarIndexState({
    isAvailable: !isBoardMode && isDesktopTaskLayout && !selectedReleaseId,
    tasks: presentedTasks,
    sections: taskSections,
    openReleaseIds,
    showAllYours,
    showDone,
  });
  const isTaskListInSidebar = taskIndex.isActive;
  const navigableTasks = isTaskListInSidebar ? taskIndex.tasks : visibleTasks;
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
    !isBoardMode && !isActiveListLoading && presentedTasks.length === 0;
  // With the list in the sidebar the page shows only loading and empty states.
  const pageShowsTaskList =
    !isTaskListInSidebar || isActiveListLoading || showTaskWorkbenchEmptyState;
  const selectedTaskIndex = effectiveSelectedTaskId
    ? navigableTasks.findIndex(task => task.id === effectiveSelectedTaskId)
    : -1;
  const canSelectPrevious = selectedTaskIndex > 0;
  const canSelectNext =
    selectedTaskIndex !== -1 && selectedTaskIndex < navigableTasks.length - 1;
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

  // One panel at a time: a task's release opens in place of its task
  // panel, and the row stays chosen so the highlight and the panel agree.
  const openReleaseSidebar = useCallback(
    (task: TaskView) => {
      if (!task.releaseId) return;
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
      setSelectedTaskId(task.id);
      openReleasePanel(task.id, task.releaseId);
    },
    [editorSaveStatus, openReleasePanel, selectedTaskEditorId]
  );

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
      closeReleasePanel();
      if (taskListScrollTopRef.current === null) {
        taskListScrollTopRef.current =
          taskListScrollRef.current?.scrollTop ?? 0;
      }
      setSelectedTaskId(task.id);
    },
    [closeReleasePanel, editorSaveStatus, selectedTaskEditorId]
  );

  const closeTaskDocument = useCallback(() => {
    if (editorSaveStatus !== 'idle' && editorSaveStatus !== 'saved') {
      toast.error('Wait for this task to save before closing it.');
      return;
    }
    const closingTaskId = selectedTaskId;
    const scrollTop = taskListScrollTopRef.current;
    taskListScrollTopRef.current = null;
    setSelectedTaskId(null);
    globalThis.requestAnimationFrame(() => {
      const list = taskListScrollRef.current;
      if (!list) return;
      if (scrollTop !== null) list.scrollTop = scrollTop;
      if (!closingTaskId) return;
      list
        .querySelector<HTMLElement>(
          `[data-testid="task-line-row-${CSS.escape(closingTaskId)}"] button`
        )
        ?.focus({ preventScroll: true });
    });
  }, [editorSaveStatus, selectedTaskId]);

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

  const { getTaskDetailMenuItems, getTaskOverflowMenuItems, updateTaskField } =
    useTaskActions({
      finish: useCallback(
        (id: string) => {
          if (isBoardMode) return false;
          const task =
            selectedTask?.id === id
              ? selectedTask
              : tasks.find(row => row.id === id);
          if (!task || !canFinish(task)) return false;
          completion.finish(task);
          return true;
        },
        [completion, isBoardMode, selectedTask, tasks]
      ),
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
          editorExpectedMutationVersionRef.current =
            task.mutationVersion ?? null;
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

  useEffect(() => {
    if (isBoardMode) {
      return;
    }

    if (isLoading) {
      return;
    }

    if (selectedTaskId && completion.pending.has(selectedTaskId)) {
      const index = navigableTasks.findIndex(
        task => task.id === selectedTaskId
      );
      const available = (task: TaskView) => !completion.pending.has(task.id);
      const next =
        navigableTasks.slice(index + 1).find(available) ??
        navigableTasks.slice(0, index).findLast(available);
      if (next && (editorSaveStatus === 'idle' || editorSaveStatus === 'saved'))
        setSelectedTaskId(next.id);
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
  }, [
    completion.pending,
    navigableTasks,
    editorSaveStatus,
    isBoardMode,
    isLoading,
    selectedTaskId,
    tasks,
  ]);

  // JOV-17988: with the list in the sidebar a task is always the document.
  // Open the first one, or the row that took a removed task's place; never
  // replace a task someone chose.
  const indexPositionRef = useRef(0);
  useEffect(() => {
    if (!isTaskListInSidebar || isActiveListLoading) return;
    const indexTasks = taskIndex.tasks;
    if (selectedTaskId !== null) {
      const position = indexTasks.findIndex(task => task.id === selectedTaskId);
      if (position !== -1) indexPositionRef.current = position;
      return;
    }
    const nextTask =
      indexTasks[Math.min(indexPositionRef.current, indexTasks.length - 1)];
    if (nextTask) openTaskDocument(nextTask);
  }, [
    isActiveListLoading,
    isTaskListInSidebar,
    openTaskDocument,
    selectedTaskId,
    taskIndex.tasks,
  ]);

  const selectTaskByIndex = useCallback(
    (index: number) => {
      const nextTask = navigableTasks[index];
      if (!nextTask) {
        return;
      }

      openTaskDocument(nextTask);
    },
    [navigableTasks, openTaskDocument]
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
    if (selectedTaskId === null) taskListScrollTopRef.current = null;
  }, [selectedTaskId]);

  useEffect(() => {
    if (!isTaskDocumentOpen || !selectedTaskId) return;
    const listRoot = isTaskListInSidebar
      ? document.querySelector<HTMLElement>(
          '[data-sidebar-contextual-list="true"]'
        )
      : taskListScrollRef.current;
    listRoot
      ?.querySelector<HTMLElement>(
        `[data-testid="task-line-row-${CSS.escape(selectedTaskId)}"]`
      )
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [isTaskDocumentOpen, isTaskListInSidebar, selectedTaskId]);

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

      if (selectedTask && !isTaskListInSidebar) {
        event.preventDefault();
        closeTaskDocument();
      }
    },
    [closeTaskDocument, headerMode, isTaskListInSidebar, selectedTask]
  );

  const handleRowNavigationShortcut = useCallback(
    (action: 'next' | 'prev', event: KeyboardEvent) => {
      event.preventDefault();

      if (!selectedTask) {
        selectTaskByIndex(action === 'next' ? 0 : navigableTasks.length - 1);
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
      navigableTasks.length,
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

  const closeReleaseSidebar = closeReleasePanel;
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

  const renderTaskRowActions = useCallback(
    (task: TaskView) => (
      <TaskRowActionMenu
        items={
          canFinish(task)
            ? [
                {
                  id: 'mark-done',
                  label: 'Mark Done',
                  onClick: () => completion.finish(task),
                },
                { type: 'separator' },
                ...getTaskOverflowMenuItems(task),
              ]
            : getTaskOverflowMenuItems(task)
        }
        selected={task.id === effectiveSelectedTaskId}
        visibility='hover'
      />
    ),
    [completion, effectiveSelectedTaskId, getTaskOverflowMenuItems]
  );
  const sectionedTaskList = (
    <TaskSectionedList
      completion={completion}
      sections={taskSections}
      selectedTaskId={effectiveSelectedTaskId}
      onOpenTask={openTaskDocument}
      renderActions={renderTaskRowActions}
      showAllYours={showAllYours}
      onShowAllYours={() => setShowAllYours(true)}
      openReleaseIds={openReleaseIds}
      onToggleRelease={toggleOlderRelease}
      showDone={showDone}
      onToggleDone={() => setShowDone(current => !current)}
    />
  );
  useRegisterTaskSidebarIndex(taskIndex, {
    completion,
    selectedTaskId: effectiveSelectedTaskId,
    isLoading: isActiveListLoading,
    onOpenTask: openTaskDocument,
    renderActions: renderTaskRowActions,
    onShowAllYours: showAllYoursTasks,
    onToggleRelease: toggleOlderRelease,
    onToggleDone: toggleDoneTasks,
  });
  // The artist can edit the open document or change a filter during the request.
  // Use the latest guarded opener when the server responds.
  const revealCreatedTask = useRef<(task: TaskView) => void>(() => {});
  useIsomorphicLayoutEffect(() => {
    revealCreatedTask.current = task => {
      if (task.creatorProfileId !== profileId) return;
      setDraftTitle('');
      setHeaderMode('default');
      setCreatedTask(task);
      setRecentTaskId(task.id);
      try {
        sessionStorage.setItem(recentTaskKey, task.id);
      } catch {
        // Storage can be disabled. The current view still reveals the task.
      }
      if (statusFilter !== task.status) setStatusFilter('all');
      if (priorityFilter !== task.priority) setPriorityFilter('all');
      if (assigneeFilter !== task.assigneeKind) setAssigneeFilter('all');
      if (
        searchFilter &&
        !task.title.toLowerCase().includes(searchFilter.toLowerCase())
      ) {
        setPills([]);
      }
      if (!filterTasksByQuery([task], taskIndex.query).length) {
        taskIndex.setQuery('');
      }
      openTaskDocument(task);
    };
  });

  const handleCreateTask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const title = draftTitle.trim();
    if (!title || createTaskMutation.isPending) {
      return;
    }

    if (editorSaveStatus !== 'idle' && editorSaveStatus !== 'saved') {
      toast.error('Wait for this task to save before opening another task.');
      return;
    }
    createTaskMutation.mutate(
      { title },
      {
        onSuccess: task => revealCreatedTask.current(task),
      }
    );
  };

  const taskEmptyState =
    headerMode === 'create' ? null : (
      <TaskEmptyState
        hasFilters={hasFilters}
        jovieTaskCount={jovieTaskCount}
        onClearFilters={clearFilters}
        onShowJovieTasks={showJovieTasks}
        onOpenComposer={() => setHeaderMode('create')}
        onOpenReleases={openReleases}
      />
    );
  const isActiveLoading =
    isResolvingProfile ||
    (isBoardMode ? isActiveBoardLoading : isActiveListLoading);

  let taskListContent: React.ReactNode;
  if (isActiveLoading) {
    taskListContent = <TaskWorkspaceLoadingRows />;
  } else if (showTaskWorkbenchEmptyState) {
    taskListContent = isDesktopTaskLayout ? (
      <div className='flex h-full items-center justify-center px-6 py-6'>
        <div className='w-full max-w-[26rem] px-6 py-8'>{taskEmptyState}</div>
      </div>
    ) : (
      <div className='px-4 pt-6'>{taskEmptyState}</div>
    );
  } else if (isBoardMode) {
    taskListContent = (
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
  } else {
    taskListContent = (
      <TaskLineDensityContext.Provider
        value={isTaskDocumentOpen ? 'narrow' : 'full'}
      >
        {sectionedTaskList}
      </TaskLineDensityContext.Provider>
    );
  }
  const taskDocumentPanel =
    selectedTask && !selectedReleaseId ? (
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
        onClose={isTaskListInSidebar ? undefined : closeTaskDocument}
        onOpenRelease={openReleaseSidebar}
        onUpdateStatus={(taskId, status) => updateTaskField(taskId, { status })}
        onUpdatePriority={(taskId, priority) =>
          updateTaskField(taskId, { priority })
        }
        onUpdateAssignee={(taskId, assigneeKind) =>
          updateTaskField(taskId, { assigneeKind })
        }
        actionItems={getTaskDetailMenuItems(selectedTask)}
        artistName={artistName}
        compactMetadata={isBoardMode}
      />
    ) : null;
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
          className='flex min-h-0 flex-1 flex-col gap-1 overflow-hidden'
          data-testid='tasks-content-panel'
        >
          {activeIsError ? (
            <TaskErrorState
              onRetry={() => {
                Promise.resolve(refetchActiveTasks()).catch(() => {});
              }}
            />
          ) : isBoardMode ? (
            <div
              className={cn(
                'grid min-h-0 min-w-0 flex-1 grid-cols-1 overflow-hidden',
                selectedTask
                  ? 'lg:grid-cols-[minmax(0,1fr)_minmax(18rem,20rem)] xl:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]'
                  : 'lg:grid-cols-1'
              )}
            >
              <div
                data-testid='task-list-pane'
                className={cn(
                  TASK_WORKSPACE_PANE_CLASSNAME,
                  'min-w-0',
                  showTaskListPane ? 'block' : 'hidden'
                )}
              >
                {taskListContent}
              </div>
              {taskDocumentPanel ? (
                <div
                  data-testid='task-document-pane'
                  className={cn(
                    TASK_WORKSPACE_PANE_CLASSNAME,
                    'min-w-0 lg:flex lg:border-l lg:border-[color-mix(in_oklab,var(--app-shell-border)_74%,transparent)]',
                    isDesktopTaskLayout ? 'hidden' : 'flex'
                  )}
                >
                  {taskDocumentPanel}
                </div>
              ) : null}
            </div>
          ) : (
            <div className='flex min-h-0 min-w-0 flex-1 overflow-hidden'>
              <div
                ref={taskListScrollRef}
                data-testid='task-list-pane'
                data-layout={
                  isTaskListInSidebar
                    ? 'sidebar-index'
                    : isTaskDocumentOpen
                      ? 'document'
                      : 'list'
                }
                data-task-list-density={isTaskDocumentOpen ? 'narrow' : 'full'}
                className={cn(
                  'min-h-0 min-w-0 overflow-y-auto overscroll-contain',
                  isTaskDocumentOpen
                    ? 'w-(--tasks-list-pane-width) flex-none border-r border-subtle'
                    : 'flex-1',
                  showTaskListPane && pageShowsTaskList ? 'block' : 'hidden'
                )}
              >
                <div className='w-full px-1 pb-24'>
                  {pageShowsTaskList ? taskListContent : null}
                </div>
              </div>
              {taskDocumentPanel ? (
                <section
                  data-testid='task-document-pane'
                  aria-label='Task'
                  className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
                >
                  {taskDocumentPanel}
                </section>
              ) : null}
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

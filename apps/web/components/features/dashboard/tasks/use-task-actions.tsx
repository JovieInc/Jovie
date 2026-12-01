'use client';

import { UserAvatar } from '@jovie/ui';
import { FileText, Layers, Sparkles, Trash2 } from 'lucide-react';
import { useCallback } from 'react';
import { toast } from '@/components/feedback';
import { isPitchRelatedText } from '@/lib/services/pitch/targets';
import type {
  TaskAssigneeKind,
  TaskPriority,
  TaskView,
} from '@/lib/tasks/types';
import { getAccentCssVars } from '@/lib/ui/accent-palette';
import { cn } from '@/lib/utils';
import { PriorityBars } from './TaskListRow';
import { buildTaskActionMenuItems } from './task-action-registry';
import {
  getTaskAssigneeVisual,
  getTaskPriorityVisual,
  getTaskStageVisual,
  getTaskStatusVisual,
} from './task-presentation';

export function TaskPriorityLeadingVisual({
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

export function TaskAssigneeLeadingVisual({
  assigneeKind,
  artistName,
}: Readonly<{
  assigneeKind: TaskAssigneeKind;
  artistName?: string | null;
}>) {
  const meta = getTaskAssigneeVisual(assigneeKind, artistName);

  return <UserAvatar name={meta.avatarName} size='xs' />;
}

export function useTaskActions({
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
        Pick<
          TaskView,
          | 'status'
          | 'priority'
          | 'assigneeKind'
          | 'assigneeUserId'
          | 'assigneeAgentId'
          | 'assigneeContactPersonId'
          | 'agentStatus'
        >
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
        Pick<
          TaskView,
          | 'status'
          | 'priority'
          | 'assigneeKind'
          | 'assigneeUserId'
          | 'assigneeAgentId'
          | 'assigneeContactPersonId'
          | 'agentStatus'
        >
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

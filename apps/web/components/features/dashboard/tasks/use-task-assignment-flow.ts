'use client';

import { useCallback, useEffect, useMemo } from 'react';
import { toast } from '@/components/feedback';
import {
  isFormElement,
  resolveTableNavAction,
  type TableNavAction,
} from '@/components/organisms/table/utils/tableKeyMap';
import { openChatWithPrompt } from '@/lib/chat/open-chat-with-prompt';
import {
  buildJovieDelegationPrompt,
  suggestTaskAssignee,
} from '@/lib/tasks/flow-routing';
import type {
  TaskAssigneeDirectory,
  TaskAssigneeSelection,
  TaskStatus,
  TaskView,
} from '@/lib/tasks/types';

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

type UpdateTaskField = (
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
) => void;

export function useTaskAssignmentFlow(input: {
  readonly updateTaskField: UpdateTaskField;
  readonly router: Parameters<typeof openChatWithPrompt>[1];
  readonly reviewAgentWorkMutation: {
    mutate: (
      variables: {
        taskId: string;
        decision: 'approve' | 'request_changes';
        expectedMutationVersion?: number;
      },
      options: {
        onSuccess: (saved: TaskView) => void;
        onError: () => void;
      }
    ) => void;
  };
  readonly editorTaskId: string | null;
  readonly editorExpectedMutationVersionRef: { current: number | null };
  readonly latestSelectedTaskIdRef: { current: string | null };
  readonly meUserId: string | null;
  readonly assigneeFilter: string;
  readonly assigneeDirectory: TaskAssigneeDirectory | undefined;
  readonly setDraftAssignee: (value: TaskAssigneeSelection) => void;
  readonly setDraftAssigneeExplicit: (value: boolean) => void;
  readonly setHeaderMode: (value: 'default' | 'create') => void;
  readonly headerMode: 'default' | 'create';
  readonly draftAssigneeExplicit: boolean;
  readonly draftTitle: string;
  readonly draftAssignee: TaskAssigneeSelection;
  readonly closeTaskDocument: () => void;
  readonly selectedTask: TaskView | null;
  readonly selectTaskByIndex: (index: number) => void;
  readonly visibleTasksLength: number;
  readonly selectNextTask: () => void;
  readonly selectPreviousTask: () => void;
  readonly assigneePickerOpen: boolean;
  readonly draftAssigneePickerOpen: boolean;
  readonly taskPendingDelete: TaskView | null;
  readonly setAssigneePickerOpen: (open: boolean) => void;
}) {
  const {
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
    visibleTasksLength,
    selectNextTask,
    selectPreviousTask,
    assigneePickerOpen,
    draftAssigneePickerOpen,
    taskPendingDelete,
    setAssigneePickerOpen,
  } = input;

  const handleUpdateAssignee = useCallback(
    (taskId: string, selection: TaskAssigneeSelection) => {
      updateTaskField(taskId, {
        assigneeKind: selection.assigneeKind,
        assigneeUserId:
          selection.assigneeKind === 'human'
            ? (selection.assigneeUserId ?? null)
            : null,
        assigneeAgentId:
          selection.assigneeKind === 'agent'
            ? (selection.assigneeAgentId ?? null)
            : null,
        assigneeContactPersonId:
          selection.assigneeKind === 'contact'
            ? (selection.assigneeContactPersonId ?? null)
            : null,
        agentStatus:
          selection.assigneeKind === 'jovie' ||
          selection.assigneeKind === 'agent'
            ? 'queued'
            : 'idle',
      });
    },
    [updateTaskField]
  );

  const handleRunWithJovie = useCallback(
    (task: TaskView) => {
      updateTaskField(task.id, {
        assigneeKind: 'jovie',
        status:
          task.status === 'todo' || task.status === 'backlog'
            ? 'in_progress'
            : task.status,
        agentStatus: 'drafting',
      });
      openChatWithPrompt(buildJovieDelegationPrompt(task), router);
    },
    [router, updateTaskField]
  );

  const handleApproveAgentWork = useCallback(
    (task: TaskView) => {
      reviewAgentWorkMutation.mutate(
        {
          taskId: task.id,
          decision: 'approve',
          expectedMutationVersion:
            task.id === editorTaskId
              ? (editorExpectedMutationVersionRef.current ?? undefined)
              : task.mutationVersion,
        },
        {
          onSuccess: saved => {
            if (saved.id === latestSelectedTaskIdRef.current) {
              editorExpectedMutationVersionRef.current =
                saved.mutationVersion ?? null;
            }
            toast.success('Approved and completed');
          },
          onError: () => toast.error("Couldn't approve task"),
        }
      );
    },
    [
      editorExpectedMutationVersionRef,
      editorTaskId,
      latestSelectedTaskIdRef,
      reviewAgentWorkMutation,
    ]
  );

  const handleRequestAgentChanges = useCallback(
    (task: TaskView) => {
      reviewAgentWorkMutation.mutate(
        {
          taskId: task.id,
          decision: 'request_changes',
          expectedMutationVersion:
            task.id === editorTaskId
              ? (editorExpectedMutationVersionRef.current ?? undefined)
              : task.mutationVersion,
        },
        {
          onSuccess: saved => {
            if (saved.id === latestSelectedTaskIdRef.current) {
              editorExpectedMutationVersionRef.current =
                saved.mutationVersion ?? null;
            }
            toast.success('Sent back to agent for revision');
          },
          onError: () => toast.error("Couldn't request changes"),
        }
      );
    },
    [
      editorExpectedMutationVersionRef,
      editorTaskId,
      latestSelectedTaskIdRef,
      reviewAgentWorkMutation,
    ]
  );

  const openCreateComposer = useCallback(() => {
    let seeded: TaskAssigneeSelection = {
      assigneeKind: 'human',
      assigneeUserId: meUserId,
      label: 'Me',
    };
    if (assigneeFilter === 'jovie') {
      seeded = {
        assigneeKind: 'jovie',
        label: 'Jovie',
        roleLabel: 'Built-in agent',
      };
    } else if (assigneeFilter === 'agent') {
      const firstAgent = assigneeDirectory?.agents.find(
        agent => agent.status === 'connected'
      );
      if (firstAgent) {
        seeded = {
          assigneeKind: 'agent',
          assigneeAgentId: firstAgent.id,
          label: firstAgent.name,
          roleLabel: firstAgent.roleLabel,
        };
      }
    }
    setDraftAssignee(seeded);
    setDraftAssigneeExplicit(false);
    setHeaderMode('create');
  }, [
    assigneeDirectory?.agents,
    assigneeFilter,
    meUserId,
    setDraftAssignee,
    setDraftAssigneeExplicit,
    setHeaderMode,
  ]);

  const flowRouteSuggestion = useMemo(() => {
    if (headerMode !== 'create' || draftAssigneeExplicit) return null;
    if (/@[a-z0-9._-]{2,32}/i.test(draftTitle)) return null;
    const suggestion = suggestTaskAssignee(draftTitle, assigneeDirectory);
    if (!suggestion) return null;
    if (
      suggestion.assignee.assigneeKind === draftAssignee.assigneeKind &&
      suggestion.assignee.assigneeAgentId === draftAssignee.assigneeAgentId &&
      suggestion.assignee.assigneeContactPersonId ===
        draftAssignee.assigneeContactPersonId
    ) {
      return null;
    }
    return suggestion;
  }, [
    assigneeDirectory,
    draftAssignee.assigneeAgentId,
    draftAssignee.assigneeContactPersonId,
    draftAssignee.assigneeKind,
    draftAssigneeExplicit,
    draftTitle,
    headerMode,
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
    [closeTaskDocument, headerMode, selectedTask, setHeaderMode]
  );

  const handleRowNavigationShortcut = useCallback(
    (action: 'next' | 'prev', event: KeyboardEvent) => {
      event.preventDefault();

      if (!selectedTask) {
        selectTaskByIndex(action === 'next' ? 0 : visibleTasksLength - 1);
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
      visibleTasksLength,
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
        return;
      }

      if (
        isFormElement(event.target) ||
        assigneePickerOpen ||
        draftAssigneePickerOpen ||
        taskPendingDelete !== null
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'c' && headerMode === 'default') {
        event.preventDefault();
        openCreateComposer();
        return;
      }
      if (!selectedTask) return;

      if (key === 'a') {
        event.preventDefault();
        setAssigneePickerOpen(true);
        return;
      }
      if (key === 'l' && selectedTask.assigneeKind !== 'jovie') {
        event.preventDefault();
        handleUpdateAssignee(selectedTask.id, {
          assigneeKind: 'jovie',
          label: 'Jovie',
        });
        toast.success('Delegated to Jovie');
        return;
      }
      if (key === 'd') {
        event.preventDefault();
        const nextStatus: TaskStatus =
          selectedTask.status === 'done' ? 'todo' : 'done';
        updateTaskField(selectedTask.id, { status: nextStatus });
      }
    }

    globalThis.addEventListener('keydown', handleKeyDown);
    return () => {
      globalThis.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    assigneePickerOpen,
    draftAssigneePickerOpen,
    setAssigneePickerOpen,
    handleCloseShortcut,
    handleRowNavigationShortcut,
    handleUpdateAssignee,
    headerMode,
    openCreateComposer,
    selectedTask,
    taskPendingDelete,
    updateTaskField,
  ]);

  return {
    flowRouteSuggestion,
    handleApproveAgentWork,
    handleRequestAgentChanges,
    handleRunWithJovie,
    handleUpdateAssignee,
    openCreateComposer,
  };
}

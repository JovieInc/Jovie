'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  bulkUpdateTasks,
  createTask,
  deleteTask,
  moveTask,
  updateTask,
} from '@/app/app/(shell)/dashboard/tasks/task-actions';
import { isWaitingTask } from '@/lib/inbox/waiting';
import {
  applyTaskBoardMove,
  applyTaskListMove,
  compareTasksByBoardOrder,
} from '@/lib/tasks/task-board';
import type {
  CreateTaskInput,
  MoveTaskInput,
  TaskBoardResult,
  TaskListResult,
  TaskStats,
  TaskView,
  UpdateTaskInput,
} from '@/lib/tasks/types';
import { queryKeys } from './keys';

type TaskStatsStatusKey = Exclude<
  keyof TaskStats,
  'activeTodoCount' | 'newActiveTodoCount' | 'waitingTaskCount'
>;
type TaskListCacheEntry = readonly [
  readonly unknown[],
  TaskListResult | undefined,
];
type TaskBoardCacheEntry = readonly [
  readonly unknown[],
  TaskBoardResult | undefined,
];
type TaskDetailCacheEntry = readonly [readonly unknown[], TaskView | undefined];
type TaskStatsCacheEntry = readonly [readonly unknown[], TaskStats | undefined];
type TaskQueryClient = ReturnType<typeof useQueryClient>;

const taskUpdateTail = new Map<string, Promise<unknown>>();
const taskUpdateVersion = new Map<string, number>();

/** Test isolation. The queue is module state so overlapping writes share a version. */
export function resetQueuedTaskUpdatesForTests(): void {
  taskUpdateTail.clear();
  taskUpdateVersion.clear();
}

function queuedTaskMutationVersion(
  taskId: string,
  requested: number | undefined
): number | undefined {
  const remembered = taskUpdateVersion.get(taskId);
  if (remembered === undefined) return requested;
  if (requested === undefined) return remembered;
  return Math.max(remembered, requested);
}

function rememberTaskMutationVersion(
  taskId: string,
  version: number | undefined
): void {
  if (version === undefined) return;
  const remembered = taskUpdateVersion.get(taskId);
  taskUpdateVersion.set(
    taskId,
    remembered === undefined ? version : Math.max(remembered, version)
  );
}

/**
 * Same-task edits read `expectedMutationVersion` when they are scheduled.
 * A burst (title debounce plus priority, assignee, and status) therefore
 * sends one version several times, and every write after the first is
 * rejected. Run them in order and stamp each write with the version the
 * previous write committed.
 */
function enqueueTaskUpdate<T>(
  taskId: string,
  run: () => Promise<T>
): Promise<T> {
  const previous = taskUpdateTail.get(taskId) ?? Promise.resolve();
  const next = previous.then(run, run);
  taskUpdateTail.set(taskId, next);
  const settle = () => {
    if (taskUpdateTail.get(taskId) === next) {
      taskUpdateTail.delete(taskId);
      taskUpdateVersion.delete(taskId);
    }
  };
  void next.then(settle, settle);
  return next;
}

interface TaskCacheSnapshot {
  readonly previousLists: TaskListCacheEntry[];
  readonly previousBoards: TaskBoardCacheEntry[];
  readonly previousDetails: TaskDetailCacheEntry[];
  readonly previousStatsEntries: TaskStatsCacheEntry[];
}

function toTaskStatsStatusKey(status: TaskView['status']): TaskStatsStatusKey {
  return status === 'in_progress' ? 'inProgress' : status;
}

function updateTaskInList(
  list: TaskListResult | undefined,
  taskId: string,
  patch: Partial<TaskView>,
  options: Readonly<{ sort?: boolean }> = {}
): TaskListResult | undefined {
  if (!list) {
    return list;
  }

  const tasks = list.tasks.map(task =>
    task.id === taskId ? { ...task, ...patch } : task
  );

  return {
    ...list,
    tasks: options.sort ? tasks.toSorted(compareTasksByBoardOrder) : tasks,
  };
}

function updateTaskInBoard(
  board: TaskBoardResult | undefined,
  taskId: string,
  patch: Partial<TaskView>
): TaskBoardResult | undefined {
  if (!board) {
    return board;
  }

  return {
    ...board,
    columns: board.columns.map(column => ({
      ...column,
      tasks: column.tasks.map(task =>
        task.id === taskId ? { ...task, ...patch } : task
      ),
    })),
  };
}

function getCachedTask(
  previousLists: ReadonlyArray<TaskListCacheEntry>,
  previousBoards: ReadonlyArray<TaskBoardCacheEntry>,
  previousDetails: ReadonlyArray<TaskDetailCacheEntry>,
  taskId: string
): TaskView | undefined {
  for (const [, detail] of previousDetails) {
    if (detail) {
      return detail;
    }
  }

  for (const [, list] of previousLists) {
    const task = list?.tasks.find(candidate => candidate.id === taskId);
    if (task) {
      return task;
    }
  }

  for (const [, board] of previousBoards) {
    for (const column of board?.columns ?? []) {
      const task = column.tasks.find(candidate => candidate.id === taskId);
      if (task) {
        return task;
      }
    }
  }

  return undefined;
}

function getTaskCacheSnapshot(
  queryClient: TaskQueryClient,
  taskId: string
): TaskCacheSnapshot {
  return {
    previousLists: queryClient.getQueriesData<TaskListResult>({
      queryKey: queryKeys.tasks.list(),
    }),
    previousBoards: queryClient.getQueriesData<TaskBoardResult>({
      queryKey: queryKeys.tasks.board(),
    }),
    previousDetails: queryClient.getQueriesData<TaskView>({
      queryKey: queryKeys.tasks.detail(taskId),
    }),
    previousStatsEntries: queryClient.getQueriesData<TaskStats>({
      queryKey: queryKeys.tasks.stats(),
    }),
  };
}

function restoreTaskCacheSnapshot(
  queryClient: TaskQueryClient,
  snapshot: TaskCacheSnapshot
) {
  for (const [queryKey, list] of snapshot.previousLists) {
    queryClient.setQueryData(queryKey, list);
  }

  for (const [queryKey, board] of snapshot.previousBoards) {
    queryClient.setQueryData(queryKey, board);
  }

  for (const [queryKey, detail] of snapshot.previousDetails) {
    if (detail) {
      queryClient.setQueryData(queryKey, detail);
    }
  }

  for (const [queryKey, stats] of snapshot.previousStatsEntries) {
    if (stats) {
      queryClient.setQueryData(queryKey, stats);
    }
  }
}

async function invalidateTaskQueries(
  queryClient: TaskQueryClient,
  options: Readonly<{ includeStats?: boolean }> = {}
) {
  await queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
  await queryClient.invalidateQueries({
    queryKey: queryKeys.releaseTasks.all,
  });

  if (options.includeStats) {
    await queryClient.invalidateQueries({
      queryKey: queryKeys.tasks.stats(),
    });
  }
}

function getOptimisticCompletedAt(
  task: TaskView | undefined,
  nextStatus: TaskView['status'] | undefined
): Date | null | undefined {
  if (!nextStatus) {
    return undefined;
  }

  return nextStatus === 'done' ? (task?.completedAt ?? new Date()) : null;
}

// A deletion has no next status. Reassignments can change who is waiting
// without moving the task between columns.
function updateTaskStats(
  stats: TaskStats,
  previous: TaskView,
  nextStatus?: TaskView['status'],
  assigneeKind = previous.assigneeKind
): TaskStats {
  const counts = { ...stats };
  const from = toTaskStatsStatusKey(previous.status);
  counts[from] = Math.max(0, counts[from] - 1);
  if (nextStatus) counts[toTaskStatsStatusKey(nextStatus)] += 1;

  const nowWaiting =
    nextStatus && isWaitingTask({ status: nextStatus, assigneeKind });
  return {
    ...counts,
    waitingTaskCount: Math.max(
      0,
      stats.waitingTaskCount -
        Number(isWaitingTask(previous)) +
        (nowWaiting ? 1 : 0)
    ),
    activeTodoCount: counts.backlog + counts.todo + counts.inProgress,
  };
}

function patchMovedTaskBoards(
  queryClient: TaskQueryClient,
  previousBoards: ReadonlyArray<TaskBoardCacheEntry>,
  input: MoveTaskInput
) {
  for (const [queryKey, board] of previousBoards) {
    queryClient.setQueryData(queryKey, applyTaskBoardMove(board, input));
  }
}

function patchMovedTaskLists(
  queryClient: TaskQueryClient,
  previousLists: ReadonlyArray<TaskListCacheEntry>,
  input: MoveTaskInput
) {
  for (const [queryKey, list] of previousLists) {
    queryClient.setQueryData(queryKey, applyTaskListMove(list, input));
  }
}

function getOptimisticMoveCompletedAt(
  detail: TaskView,
  nextStatus: TaskView['status']
): Date | null {
  if (nextStatus === 'done') {
    return detail.completedAt ?? new Date();
  }

  return nextStatus !== detail.status ? null : detail.completedAt;
}

function patchMovedTaskDetails(
  queryClient: TaskQueryClient,
  previousDetails: ReadonlyArray<TaskDetailCacheEntry>,
  input: MoveTaskInput
) {
  for (const [queryKey, detail] of previousDetails) {
    if (!detail) {
      continue;
    }

    queryClient.setQueryData(queryKey, {
      ...detail,
      status: input.toStatus,
      completedAt: getOptimisticMoveCompletedAt(detail, input.toStatus),
    });
  }
}

function patchMovedTaskStatsIfNeeded(
  queryClient: TaskQueryClient,
  previousStatsEntries: ReadonlyArray<TaskStatsCacheEntry>,
  previousTask: TaskView | undefined,
  nextStatus: TaskView['status']
) {
  if (!previousTask || previousTask.status === nextStatus) {
    return;
  }

  for (const [queryKey, stats] of previousStatsEntries) {
    if (!stats) {
      continue;
    }

    queryClient.setQueryData(
      queryKey,
      updateTaskStats(stats, previousTask, nextStatus)
    );
  }
}

export function useCreateTaskMutation(onError: () => void) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateTaskInput) => createTask(data),
    onError,
    onSuccess: async () => {
      await invalidateTaskQueries(queryClient);
    },
  });
}

export function useUpdateTaskMutation({ optimistic = true } = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      taskId,
      data,
    }: {
      readonly taskId: string;
      readonly data: UpdateTaskInput;
    }) =>
      enqueueTaskUpdate(taskId, () => {
        const expectedMutationVersion = queuedTaskMutationVersion(
          taskId,
          data.expectedMutationVersion
        );
        const nextData =
          expectedMutationVersion === data.expectedMutationVersion
            ? data
            : { ...data, expectedMutationVersion };
        return updateTask(taskId, nextData).then(saved => {
          rememberTaskMutationVersion(taskId, saved.mutationVersion);
          return saved;
        });
      }),
    onMutate: async ({ taskId, data }) => {
      // Completion has a row-local preview. Leave shared counts and other
      // concurrent writes alone until the server refetch.
      if (!optimistic) return undefined;
      await queryClient.cancelQueries({ queryKey: queryKeys.tasks.all });

      const snapshot = getTaskCacheSnapshot(queryClient, taskId);
      const previousTask = getCachedTask(
        snapshot.previousLists,
        snapshot.previousBoards,
        snapshot.previousDetails,
        taskId
      );
      const optimisticCompletedAt =
        data.completedAt === undefined
          ? getOptimisticCompletedAt(previousTask, data.status)
          : data.completedAt;
      const {
        descriptionContent: _descriptionContent,
        expectedMutationVersion: _expectedMutationVersion,
        ...optimisticData
      } = data;
      const optimisticPatch: Partial<TaskView> = {
        ...optimisticData,
        ...(optimisticCompletedAt === undefined
          ? {}
          : { completedAt: optimisticCompletedAt }),
      };

      for (const [queryKey, list] of snapshot.previousLists) {
        queryClient.setQueryData(
          queryKey,
          updateTaskInList(list, taskId, optimisticPatch, {
            sort: data.status !== undefined,
          })
        );
      }

      for (const [queryKey, board] of snapshot.previousBoards) {
        const boardWithStatusUpdate = data.status
          ? applyTaskBoardMove(board, {
              taskId,
              toStatus: data.status,
            })
          : board;

        queryClient.setQueryData(
          queryKey,
          updateTaskInBoard(boardWithStatusUpdate, taskId, optimisticPatch)
        );
      }

      for (const [queryKey, detail] of snapshot.previousDetails) {
        if (!detail) {
          continue;
        }

        queryClient.setQueryData(queryKey, {
          ...detail,
          ...optimisticPatch,
        });
      }

      if (previousTask && (data.status || data.assigneeKind)) {
        for (const [queryKey, stats] of snapshot.previousStatsEntries) {
          if (!stats) {
            continue;
          }

          queryClient.setQueryData(
            queryKey,
            updateTaskStats(
              stats,
              previousTask,
              data.status ?? previousTask.status,
              data.assigneeKind
            )
          );
        }
      }

      return snapshot;
    },
    onError: (_error, { taskId }, context) => {
      if (!context) {
        return;
      }

      restoreTaskCacheSnapshot(queryClient, context);
    },
    onSettled: async () => {
      await invalidateTaskQueries(queryClient);
    },
  });
}

export function useBulkUpdateTasksMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      taskIds,
      data,
    }: {
      readonly taskIds: string[];
      readonly data: UpdateTaskInput;
    }) => bulkUpdateTasks(taskIds, data),
    onSuccess: async () => {
      await invalidateTaskQueries(queryClient);
    },
  });
}

export function useMoveTaskMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: MoveTaskInput) => moveTask(input),
    onMutate: async input => {
      await queryClient.cancelQueries({ queryKey: queryKeys.tasks.all });

      const snapshot = getTaskCacheSnapshot(queryClient, input.taskId);
      const previousTask = getCachedTask(
        snapshot.previousLists,
        snapshot.previousBoards,
        snapshot.previousDetails,
        input.taskId
      );

      patchMovedTaskBoards(queryClient, snapshot.previousBoards, input);
      patchMovedTaskLists(queryClient, snapshot.previousLists, input);
      patchMovedTaskDetails(queryClient, snapshot.previousDetails, input);
      patchMovedTaskStatsIfNeeded(
        queryClient,
        snapshot.previousStatsEntries,
        previousTask,
        input.toStatus
      );

      return snapshot;
    },
    onError: (_error, _input, context) => {
      if (!context) {
        return;
      }

      restoreTaskCacheSnapshot(queryClient, context);
    },
    onSettled: async () => {
      await invalidateTaskQueries(queryClient, {
        includeStats: true,
      });
    },
  });
}

export function useDeleteTaskMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (taskId: string) => deleteTask(taskId),
    onMutate: async taskId => {
      await queryClient.cancelQueries({ queryKey: queryKeys.tasks.all });

      const snapshot = getTaskCacheSnapshot(queryClient, taskId);
      const previousTask = getCachedTask(
        snapshot.previousLists,
        snapshot.previousBoards,
        snapshot.previousDetails,
        taskId
      );

      for (const [queryKey, list] of snapshot.previousLists) {
        if (!list) {
          continue;
        }

        queryClient.setQueryData(queryKey, {
          ...list,
          tasks: list.tasks.filter(task => task.id !== taskId),
        });
      }

      for (const [queryKey, board] of snapshot.previousBoards) {
        if (!board) {
          continue;
        }

        const removedFromBoard = board.columns.some(column =>
          column.tasks.some(task => task.id === taskId)
        );

        queryClient.setQueryData(queryKey, {
          ...board,
          columns: board.columns.map(column => {
            const removed = column.tasks.some(task => task.id === taskId);
            return {
              ...column,
              tasks: column.tasks.filter(task => task.id !== taskId),
              totalCount: removed
                ? Math.max(0, column.totalCount - 1)
                : column.totalCount,
            };
          }),
          totalCount: removedFromBoard
            ? Math.max(0, board.totalCount - 1)
            : board.totalCount,
        });
      }

      if (previousTask) {
        for (const [queryKey, stats] of snapshot.previousStatsEntries) {
          if (!stats) {
            continue;
          }

          queryClient.setQueryData(
            queryKey,
            updateTaskStats(stats, previousTask)
          );
        }
      }

      return snapshot;
    },
    onError: (_error, taskId, context) => {
      if (!context) {
        return;
      }

      restoreTaskCacheSnapshot(queryClient, context);
    },
    onSettled: async () => {
      await invalidateTaskQueries(queryClient, { includeStats: true });
    },
  });
}

'use client';

import {
  createElement,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { SidebarContext } from '@/components/shell/SidebarContext';
import {
  type ShellSidebarOverride,
  useHasShellSidebarOverrideHost,
  useRegisterShellSidebarOverride,
} from '@/contexts/ShellSidebarOverrideContext';
import {
  buildTaskSections,
  filterTasksByQuery,
  flattenTaskSections,
  type TaskSections,
} from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { TaskSidebarIndexList } from './TaskSectionedList';

export interface TaskSidebarIndexState {
  /** The list lives in the sidebar footprint instead of the page. */
  readonly isActive: boolean;
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly isFiltering: boolean;
  readonly sections: TaskSections;
  readonly openReleaseIds: ReadonlySet<string>;
  readonly showAllYours: boolean;
  readonly showDone: boolean;
  /** The rows the index shows, in order, for next and previous. */
  readonly tasks: readonly TaskView[];
}

/**
 * JOV-17988: on the desktop list with the sidebar open, the task list always
 * lives in the sidebar's own footprint beside the global icons. Folded or on
 * a phone the page keeps its own list.
 */
export function useTaskSidebarIndexState({
  isAvailable,
  tasks,
  sections,
  openReleaseIds,
  showAllYours,
  showDone,
}: {
  readonly isAvailable: boolean;
  readonly tasks: readonly TaskView[];
  readonly sections: TaskSections;
  readonly openReleaseIds: ReadonlySet<string>;
  readonly showAllYours: boolean;
  readonly showDone: boolean;
}): TaskSidebarIndexState {
  const [query, setQuery] = useState('');
  const sidebar = useContext(SidebarContext);
  const hasHost = useHasShellSidebarOverrideHost();
  const isActive =
    isAvailable &&
    hasHost &&
    sidebar !== null &&
    !sidebar.isMobile &&
    sidebar.state === 'open';
  const isFiltering = query.trim() !== '';
  const indexSections = useMemo(
    () =>
      isFiltering
        ? buildTaskSections(filterTasksByQuery(tasks, query))
        : sections,
    [isFiltering, query, sections, tasks]
  );
  const indexOpenReleaseIds = useMemo(
    () =>
      isFiltering
        ? new Set(indexSections.olderReleases.map(group => group.releaseId))
        : openReleaseIds,
    [indexSections, isFiltering, openReleaseIds]
  );
  const indexShowAllYours = showAllYours || isFiltering;
  const indexTasks = useMemo(
    () =>
      flattenTaskSections(indexSections, {
        showAllYours: indexShowAllYours,
        openReleaseIds: indexOpenReleaseIds,
        showDone,
      }),
    [indexOpenReleaseIds, indexSections, indexShowAllYours, showDone]
  );

  return {
    isActive,
    query,
    setQuery,
    isFiltering,
    sections: indexSections,
    openReleaseIds: indexOpenReleaseIds,
    showAllYours: indexShowAllYours,
    showDone,
    tasks: indexTasks,
  };
}

/** The open task document's title field, which Enter in the filter focuses. */
export const TASK_DOCUMENT_TITLE_ID = 'task-document-title';

/**
 * Puts the index in the shell sidebar while it is active. The filter row
 * moves with ArrowUp and ArrowDown, opens the first match on Enter (or
 * focuses the open task's title), and clears then leaves the field on Escape.
 */
export function useRegisterTaskSidebarIndex(
  index: TaskSidebarIndexState,
  {
    selectedTaskId,
    isLoading,
    onOpenTask,
    getMenuItems,
    renderActions,
    onShowAllYours,
    onToggleRelease,
    onToggleDone,
  }: {
    readonly selectedTaskId: string | null;
    /** While tasks load the index shows no rows and no empty line. */
    readonly isLoading: boolean;
    readonly onOpenTask: (task: TaskView) => void;
    readonly getMenuItems?: (task: TaskView) => ContextMenuItemType[];
    readonly renderActions?: (task: TaskView) => ReactNode;
    readonly onShowAllYours: () => void;
    readonly onToggleRelease: (releaseId: string) => void;
    readonly onToggleDone: () => void;
  }
): void {
  const { isActive, query, setQuery, tasks } = index;
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (tasks.length === 0) return;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const current = tasks.findIndex(task => task.id === selectedTaskId);
        const start = step === 1 ? 0 : tasks.length - 1;
        const next =
          current === -1
            ? start
            : Math.min(Math.max(current + step, 0), tasks.length - 1);
        const nextTask = tasks[next];
        if (nextTask && nextTask.id !== selectedTaskId) onOpenTask(nextTask);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const [firstMatch] = tasks;
        if (firstMatch && !tasks.some(task => task.id === selectedTaskId)) {
          onOpenTask(firstMatch);
          return;
        }
        document.getElementById(TASK_DOCUMENT_TITLE_ID)?.focus();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (query) {
          setQuery('');
          return;
        }
        event.currentTarget.blur();
      }
    },
    [onOpenTask, query, selectedTaskId, setQuery, tasks]
  );

  const override = useMemo<ShellSidebarOverride | null>(
    () =>
      isActive
        ? {
            key: 'tasks-contextual-index',
            layout: 'contextual',
            search: {
              label: 'Filter Tasks',
              placeholder: 'Filter tasks',
              value: query,
              onChange: setQuery,
              onKeyDown: handleKeyDown,
            },
            content: createElement(TaskSidebarIndexList, {
              query,
              isLoading,
              sections: index.sections,
              selectedTaskId,
              onOpenTask,
              getMenuItems,
              renderActions,
              showAllYours: index.showAllYours,
              onShowAllYours,
              openReleaseIds: index.openReleaseIds,
              onToggleRelease,
              showDone: index.showDone,
              onToggleDone,
            }),
          }
        : null,
    [
      handleKeyDown,
      index.openReleaseIds,
      index.sections,
      index.showAllYours,
      index.showDone,
      isActive,
      isLoading,
      onOpenTask,
      onShowAllYours,
      onToggleDone,
      onToggleRelease,
      query,
      getMenuItems,
      renderActions,
      selectedTaskId,
      setQuery,
    ]
  );
  useRegisterShellSidebarOverride(override);
}

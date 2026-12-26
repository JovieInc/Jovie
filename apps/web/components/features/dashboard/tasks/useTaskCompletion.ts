'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isTaskClosed } from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';

type Write = (input: {
  taskId: string;
  data: { status: TaskView['status']; expectedMutationVersion?: number };
}) => Promise<TaskView>;
type Pending = {
  task: TaskView;
  index: number;
  phase: 'available' | 'undoing' | 'folding' | 'expired';
  undo: () => void;
  pause: (paused: boolean) => void;
};
export type TaskCompletion = ReturnType<typeof useTaskCompletion>;

export function canFinish(task: TaskView) {
  return !isTaskClosed(task) && task.agentStatus !== 'awaiting_review';
}

/** Only the presentation waits. The mutation promise also owns an early Undo
 * so navigating away cannot cancel either write. */
export function useTaskCompletion(
  write: Write,
  onFailure: () => void,
  rows: readonly TaskView[] = []
) {
  const [pending, setPending] = useState<ReadonlyMap<string, Pending>>(
    new Map()
  );
  const active = useRef(new Map<string, () => void>());
  useEffect(() => {
    const clocks = active.current;
    return () => {
      for (const stop of clocks.values()) stop();
      clocks.clear();
    };
  }, []);
  const finish = useCallback(
    (task: TaskView) => {
      const { id } = task;
      if (!canFinish(task) || active.current.has(id)) return;
      let remaining = 4000;
      let started = Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => {
        clearTimeout(timer);
        timer = undefined;
      };
      active.current.set(id, stop);
      const remove = () => {
        stop();
        active.current.delete(id);
        setPending(current => {
          const next = new Map(current);
          next.delete(id);
          return next;
        });
      };
      const phase = (value: Pending['phase']) =>
        setPending(current => {
          const entry = current.get(id);
          return entry
            ? new Map(current).set(id, { ...entry, phase: value })
            : current;
        });
      let expired = false;
      let dismissed = false;
      let acknowledged = false;
      let undoing = false;
      const saved = write({
        taskId: id,
        data: { status: 'done', expectedMutationVersion: task.mutationVersion },
      });
      const dismiss = () => {
        dismissed = true;
        if (acknowledged) remove();
        else phase('expired');
      };
      const fold = () => {
        expired = true;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          dismiss();
          return;
        }
        phase('folding');
        timer = setTimeout(dismiss, 250);
      };
      timer = setTimeout(fold, remaining);
      const entry: Pending = {
        task,
        index: rows.findIndex(row => row.id === id),
        phase: 'available',
        undo() {
          if (expired || undoing) return;
          undoing = true;
          stop();
          phase('undoing');
          void saved.then(
            result =>
              write({
                taskId: id,
                data: {
                  status: task.status,
                  expectedMutationVersion: result.mutationVersion,
                },
              }).then(remove, () => {
                remove();
                onFailure();
              }),
            () => {
              /* First write reports its own error. */
            }
          );
        },
        pause(paused) {
          if (undoing || expired) return;
          if (paused && timer !== undefined) {
            remaining -= Date.now() - started;
            stop();
          } else if (!paused && timer === undefined) {
            started = Date.now();
            timer = setTimeout(fold, remaining);
          }
        },
      };
      setPending(current => new Map(current).set(id, entry));
      void saved.then(
        () => {
          acknowledged = true;
          if (dismissed) remove();
        },
        () => {
          remove();
          onFailure();
        }
      );
    },
    [write, onFailure, rows]
  );
  return useMemo(
    () => ({
      pending,
      finish,
      project(source: readonly TaskView[]) {
        if (!pending.size) return source;
        const result = source.filter(task => !pending.has(task.id));
        for (const entry of [...pending.values()].sort(
          (a, b) => a.index - b.index
        )) {
          if (entry.phase !== 'expired')
            result.splice(Math.max(0, entry.index), 0, entry.task);
        }
        return result;
      },
    }),
    [pending, finish]
  );
}

export function useCompletionFocus(pending: Pending | undefined) {
  const anchor = useRef<HTMLSpanElement>(null);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!pending) return;
    const row = anchor.current?.closest<HTMLElement>('.task-line');
    if (row && pending.phase === 'available') {
      const list = row.closest('[data-task-list]');
      const rows = Array.from(
        list?.querySelectorAll<HTMLElement>('.task-line') ?? []
      );
      const i = rows.indexOf(row);
      const next = [...rows.slice(i + 1), ...rows.slice(0, i).reverse()].find(
        el => !el.dataset.completion
      );
      focusedRef.current = row.contains(document.activeElement);
      if (
        list &&
        (document.activeElement === document.body ||
          list?.contains(document.activeElement))
      ) {
        (
          next?.querySelector<HTMLElement>('button,a') ??
          row.querySelector<HTMLElement>('[data-task-undo]')
        )?.focus({ preventScroll: true });
      }
    }

    pending.pause(hoveredRef.current || focusedRef.current);
    return () => pending.pause(false);
  }, [pending]);
  return { anchor, hoveredRef, focusedRef };
}

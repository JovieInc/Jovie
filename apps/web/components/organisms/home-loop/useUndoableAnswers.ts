'use client';

import { useSyncExternalStore } from 'react';
import { toast } from '@/components/feedback';
import type { Approval, Decision } from '@/components/jovie/approval/approval';
import { subscribeCacheFence } from '@/lib/queries/cache-isolation';
import type { HomeLoopAnswer } from './HomeLoopAsks';

export const HOME_LOOP_UNDO_WINDOW_MS = 4_000;

export type Review = { item: Approval; choice: Decision };
export interface UndoableAnswerInput {
  readonly review?: Review;
  readonly id: string;
  /** Shown on the card and in the toast, e.g. "Approved". */
  readonly label: string;
  /** Sends the answer. Runs once the undo window closes; throw on failure. */
  readonly commit: () => Promise<void>;
}

function failureLabel(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Could not send. Try again.';
}

function answerToastId(id: string): string {
  return `home-loop-answer-${id}`;
}

// Tab-local shell state. Route lifetimes never own the send timer.
type Entry = HomeLoopAnswer & {
  review?: Review;
  started?: number;
  sending?: boolean;
};
const empty: Record<string, Entry> = {};
let answers = empty;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function notify() {
  for (const fn of listeners) fn();
}
function clear() {
  for (const [id, timer] of timers) {
    clearTimeout(timer);
    toast.dismiss(answerToastId(id));
  }
  timers.clear();
  answers = empty;
  notify();
}
if (typeof window !== 'undefined') {
  subscribeCacheFence(clear);
  window.addEventListener('pagehide', clear);
}
function undo(id: string) {
  if (!timers.has(id)) return;
  clearTimeout(timers.get(id));
  timers.delete(id);
  toast.dismiss(answerToastId(id));
  answers = { ...answers };
  delete answers[id];
  notify();
}
export function useUndoableAnswers({
  onCommitted,
}: {
  readonly onCommitted?: (id: string) => void;
} = {}) {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => answers,
    () => empty
  );
  function answer({ id, label, commit, review }: UndoableAnswerInput) {
    if (answers[id]?.state === 'pending') return;
    const entry: Entry = {
      label,
      state: 'pending',
      ...(review && { review, started: Date.now() }),
    };
    answers = { ...answers, [id]: entry };
    if (!review)
      toast(label, {
        id: answerToastId(id),
        duration: HOME_LOOP_UNDO_WINDOW_MS,
        action: { label: 'Undo', onClick: () => undo(id) },
      });
    timers.set(
      id,
      setTimeout(async () => {
        timers.delete(id);
        if (!review) toast.dismiss(answerToastId(id));
        const sending = { ...entry, sending: true };
        answers = { ...answers, [id]: sending };
        notify();
        try {
          await commit();
          if (answers[id] !== sending) return;
          answers = { ...answers, [id]: { label, state: 'sent' } };
          if (review) delete answers[id];
          else toast.success(label);
          onCommitted?.(id);
        } catch (error) {
          if (answers[id] !== sending) return;
          answers = {
            ...answers,
            [id]: {
              state: 'failed',
              label: failureLabel(error),
              ...(review && { review }),
            },
          };
          if (!review) toast.error(failureLabel(error));
        }
        notify();
      }, HOME_LOOP_UNDO_WINDOW_MS)
    );
    notify();
  }
  return { answers: snapshot, answer, undo };
}

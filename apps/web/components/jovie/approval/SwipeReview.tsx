'use client';

import { type ReactNode, type TouchEvent, useRef, useState } from 'react';
import type { Approval, Decision } from './approval';
import styles from './SwipeReview.module.css';

const EDGE = 32;
export const swipeDistance = (width: number) => (width * 104) / 402;
const TAP_GUARD = 500;

interface Props {
  readonly item: Approval;
  readonly disabled: boolean;
  readonly children: ReactNode;
  readonly onDecision: (choice: Decision) => void;
}

// Only task status changes are local to Tasks. A link may go live,
// a profile permission can authorize a broadcast, and a draft can send.
export function canSwipe(item: Approval) {
  return item.kind === 'task';
}

export function SwipeReview({ item, disabled, children, onDecision }: Props) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState(0);
  const ignoreUntil = useRef(0);
  const distance = useRef(0);
  if (!canSwipe(item)) return children;
  const reset = () => {
    start.current = null;
    setDrag(0);
  };
  const begin = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (
      !touch ||
      disabled ||
      event.touches.length !== 1 ||
      touch.clientX < EDGE ||
      touch.clientX > window.innerWidth - EDGE ||
      !window.matchMedia(
        '(max-width: 767px) and (prefers-reduced-motion: no-preference)'
      ).matches
    ) {
      reset();
      return;
    }
    distance.current = swipeDistance(
      event.currentTarget.clientWidth || window.innerWidth
    );
    start.current = { x: touch.clientX, y: touch.clientY };
  };
  const move = (event: TouchEvent) => {
    const origin = start.current;
    if (!origin) return;
    const touch = event.touches[0];
    if (!touch || event.touches.length !== 1) return reset();
    const dx = touch.clientX - origin.x;
    const dy = touch.clientY - origin.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) return reset();
    if (Math.abs(dx) > 8) ignoreUntil.current = performance.now() + TAP_GUARD;
    setDrag(dx);
  };
  const finish = (event: TouchEvent) => {
    const origin = start.current;
    const end = event.changedTouches[0];
    reset();
    if (!origin || !end || disabled || !drag) return;
    const dx = end.clientX - origin.x;
    ignoreUntil.current = performance.now() + TAP_GUARD;
    if (
      Math.abs(dx) <= distance.current ||
      Math.abs(dx) <= Math.abs(end.clientY - origin.y)
    )
      return;
    const choice = dx > 0 ? 'approve' : 'reject';
    onDecision(choice);
  };
  const positive = item.show ? 'Confirm' : 'Approve';
  return (
    <div
      className={styles.frame}
      onTouchStart={begin}
      onTouchMove={move}
      onTouchCancel={reset}
      onTouchEnd={finish}
      onClickCapture={event => {
        if (performance.now() < ignoreUntil.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {drag !== 0 && (
        <span
          aria-hidden
          className={styles.hint}
          data-left={drag < 0}
          style={{ width: Math.abs(drag) }}
        >
          {drag > 0 ? positive : 'Reject'}
        </span>
      )}
      <div
        className={styles.track}
        data-dragging={!!drag}
        style={{ transform: drag ? `translateX(${drag}px)` : undefined }}
      >
        {children}
      </div>
    </div>
  );
}

'use client';

import { ImageAnnotationSurface } from '@jovie/ui';
import { type ReactNode, type RefObject, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export type ReviewAnnotationPhase = 'down' | 'move' | 'up' | 'cancel';

/** One normalized point (0–1 in oriented image space). */
export type ReviewAnnotationPoint = readonly [x: number, y: number];

export interface ReviewAnnotationSurfaceProps {
  readonly ariaLabel: string;
  /** Id of the visible help text that explains the keyboard contract. */
  readonly ariaDescribedBy?: string;
  /** Shown when the frame is disabled, so the read-only state explains itself. */
  readonly readOnlyReason?: string;
  /** CSS aspect ratio of the reviewed image, e.g. `1280 / 720`. */
  readonly aspectRatio: string;
  readonly disabled?: boolean;
  /** Cursor idiom: a pin crosshair-ish cell or a drawing crosshair. */
  readonly tool?: 'pin' | 'draw';
  readonly testId?: string;
  readonly className?: string;
  /** Pointer input in normalized image space, for every button and pen. */
  readonly onPointer?: (
    phase: ReviewAnnotationPhase,
    point: ReviewAnnotationPoint
  ) => void;
  /** Arrow keys moved the cursor to a new normalized point. */
  readonly onCursorMove?: (point: ReviewAnnotationPoint) => void;
  /** Enter or Space activated the surface at the given normalized point. */
  readonly onActivate?: (point: ReviewAnnotationPoint) => void;
  /** P or D switched the annotation tool. */
  readonly onToolKey?: (tool: 'pin' | 'draw') => void;
  readonly onFocusChange?: (focused: boolean) => void;
  readonly children: ReactNode;
}

export const ANNOTATION_KEY_STEP = 0.02;
export const ANNOTATION_KEY_STEP_LARGE = 0.1;

/** Clamp one normalized coordinate into the image, never outside it. */
export function clampPoint(x: number, y: number): ReviewAnnotationPoint {
  return [
    Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0)),
    Math.min(1, Math.max(0, Number.isFinite(y) ? y : 0)),
  ];
}

/**
 * Map a client coordinate to the image's normalized space from the frame's
 * own box. The frame is the image exactly (no padding or border), so a corner
 * of the box is the corner of the image.
 */
export function normalizeClientPoint(
  frame: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'> | null,
  clientX: number,
  clientY: number
): ReviewAnnotationPoint | null {
  if (!frame || frame.width === 0 || frame.height === 0) return null;
  return clampPoint(
    (clientX - frame.left) / frame.width,
    (clientY - frame.top) / frame.height
  );
}

/** A point moved by one arrow-key step, clamped to the image. */
export function stepPoint(
  [x, y]: ReviewAnnotationPoint,
  key: string,
  step = ANNOTATION_KEY_STEP
): ReviewAnnotationPoint | null {
  const moves: Record<string, ReviewAnnotationPoint> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  };
  const move = moves[key];
  return move ? clampPoint(x + move[0], y + move[1]) : null;
}

/**
 * The shared review annotation surface: one full-bleed image frame that owns
 * its geometry, pointer-to-normalized mapping, focus ring, keyboard cursor and
 * activation. It is a focusable button surface (arrows move the cursor, Enter
 * or Space acts at it) composed on the design system's
 * `ImageAnnotationSurface` atom, which owns button semantics and the image
 * frame geometry.
 */
export function ReviewAnnotationSurface({
  ariaLabel,
  ariaDescribedBy,
  aspectRatio,
  disabled = false,
  readOnlyReason = 'This capture is read-only for your role.',
  tool = 'pin',
  testId,
  className,
  onPointer,
  onCursorMove,
  onActivate,
  onToolKey,
  onFocusChange,
  children,
}: ReviewAnnotationSurfaceProps) {
  const frameRef = useRef<HTMLButtonElement>(null);
  const [cursor, setCursor] = useState<ReviewAnnotationPoint>([0.5, 0.5]);
  const [focused, setFocused] = useState(false);

  function pointFrom(event: { clientX: number; clientY: number }) {
    return normalizeClientPoint(
      frameRef.current?.getBoundingClientRect() ?? null,
      event.clientX,
      event.clientY
    );
  }

  function emit(phase: ReviewAnnotationPhase, event: React.PointerEvent) {
    if (disabled) return;
    const point = pointFrom(event);
    if (point) onPointer?.(phase, point);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.target !== event.currentTarget || disabled) return;
    if (event.key === 'p' || event.key === 'd') {
      event.preventDefault();
      onToolKey?.(event.key === 'p' ? 'pin' : 'draw');
      return;
    }
    const step = event.shiftKey
      ? ANNOTATION_KEY_STEP_LARGE
      : ANNOTATION_KEY_STEP;
    const next = stepPoint(cursor, event.key, step);
    if (next) {
      event.preventDefault();
      setCursor(next);
      onCursorMove?.(next);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate?.(cursor);
    }
  }

  return (
    <ImageAnnotationSurface
      ref={frameRef}
      ariaLabel={ariaLabel}
      ariaDescribedBy={ariaDescribedBy}
      aspectRatio={aspectRatio}
      disabled={disabled}
      disabledReason={disabled ? readOnlyReason : undefined}
      testId={testId}
      data-tool={tool}
      data-focused={focused ? 'true' : undefined}
      className={cn(
        // Cursor idiom and caller chrome stay with the product surface; the
        // atom owns button semantics, frame geometry and the focus ring.
        disabled
          ? 'cursor-default'
          : tool === 'draw'
            ? 'cursor-crosshair touch-none'
            : 'cursor-cell',
        className
      )}
      onPointerDown={event => {
        if (disabled || event.button > 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        emit('down', event);
      }}
      onPointerMove={event => emit('move', event)}
      onPointerUp={event => emit('up', event)}
      onPointerCancel={() => {
        if (!disabled) onPointer?.('cancel', cursor);
      }}
      onKeyDown={onKeyDown}
      onFocusChange={nextFocused => {
        setFocused(nextFocused);
        onFocusChange?.(nextFocused);
      }}
    >
      {children}
      {!disabled && focused ? (
        <span
          aria-hidden='true'
          className='pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-focus'
          style={{ left: `${cursor[0] * 100}%`, top: `${cursor[1] * 100}%` }}
        />
      ) : null}
    </ImageAnnotationSurface>
  );
}

/** The frame element, for callers that measure it in tests or effects. */
export type ReviewAnnotationFrameRef = RefObject<HTMLButtonElement | null>;

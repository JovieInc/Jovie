'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

interface UseTextareaAutosizeOptions {
  /** Current textarea value */
  value: string;
  /** Minimum height in pixels */
  minHeight: number;
  /** Maximum height in pixels */
  maxHeight: number;
  /** Ref to the actual textarea element for width measurement */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

interface UseTextareaAutosizeReturn {
  /** The measured height to animate the textarea to */
  measuredHeight: number;
  /** Whether the textarea is at max height (should show overflow scroll) */
  isAtMaxHeight: boolean;
  /** Ref to attach to the textarea's parent container */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** The hidden measurement div ref */
  hiddenDivRef: React.RefObject<HTMLDivElement | null>;
  /**
   * Re-read the textarea width and remeasure now. Call from a layout effect
   * when the caller's own layout changes the field width, so the new height
   * lands in the same frame instead of one ResizeObserver frame later.
   */
  remeasureAtCurrentWidth: () => void;
}

/**
 * Height remeasure() yields for any single-line value: the 24px line plus the
 * hidden mirror's 1px top and bottom padding (HIDDEN_DIV_STYLES).
 */
export const SINGLE_LINE_MEASURED_HEIGHT = 26;

export function getTextareaMeasurementText(value: string): string {
  // A zero-width final glyph preserves an intentional trailing newline without
  // turning every non-empty single-line draft into two measured rows.
  return `${value}\u200b`;
}

/**
 * Measures textarea content height using a hidden div mirror.
 * Avoids the `height: 'auto'` trick that causes 1-frame layout collapse.
 *
 * The hidden div must be rendered inside `containerRef` with these styles:
 * - visibility: hidden
 * - position: absolute
 * - pointer-events: none
 * - height: auto
 * - Same font, padding, border, line-height, letter-spacing as textarea
 */
export function useTextareaAutosize({
  value,
  minHeight,
  maxHeight,
  textareaRef,
}: UseTextareaAutosizeOptions): UseTextareaAutosizeReturn {
  // Start at the height a one-line measurement settles on. Starting at
  // minHeight (24) made every server-rendered composer paint 2px short and
  // jump to 26px on hydration, a visible layout shift on /start.
  const [measuredHeight, setMeasuredHeight] = useState(() =>
    Math.min(maxHeight, Math.max(minHeight, SINGLE_LINE_MEASURED_HEIGHT))
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const hiddenDivRef = useRef<HTMLDivElement>(null);

  // Store current measurement inputs in refs so the ResizeObserver callback
  // always reads the latest values (avoids stale closure on width change).
  const valueRef = useRef(value);
  const minHeightRef = useRef(minHeight);
  const maxHeightRef = useRef(maxHeight);
  // Sync refs in a layout effect so they're current before remeasure runs.
  // useLayoutEffect fires before passive useEffect, same phase as remeasure.
  useLayoutEffect(() => {
    valueRef.current = value;
    minHeightRef.current = minHeight;
    maxHeightRef.current = maxHeight;
  }, [value, minHeight, maxHeight]);

  const remeasure = useCallback(() => {
    const hiddenDiv = hiddenDivRef.current;
    if (!hiddenDiv) return;

    hiddenDiv.textContent = getTextareaMeasurementText(valueRef.current);
    const scrollHeight = hiddenDiv.scrollHeight;
    const clamped = Math.max(
      minHeightRef.current,
      Math.min(scrollHeight, maxHeightRef.current)
    );
    setMeasuredHeight(clamped);
  }, []);

  const remeasureAtCurrentWidth = useCallback(() => {
    const textarea = textareaRef.current;
    const hiddenDiv = hiddenDivRef.current;
    if (!textarea || !hiddenDiv) return;
    const width = textarea.getBoundingClientRect().width;
    if (width > 0) {
      hiddenDiv.style.width = `${width}px`;
      remeasure();
    }
  }, [textareaRef, remeasure]);

  // Measure on value change
  useLayoutEffect(remeasure, [value, minHeight, maxHeight, remeasure]);

  // Sync hidden div width with the textarea's actual width (not the container row)
  // and remeasure height when width changes (responsive resize, sidebar toggle, etc.)
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || !hiddenDivRef.current) return;

    if (typeof ResizeObserver === 'undefined') return;

    // Initial sync
    remeasureAtCurrentWidth();

    const observer = new ResizeObserver(remeasureAtCurrentWidth);
    observer.observe(textarea);

    return () => observer.disconnect();
  }, [textareaRef, remeasureAtCurrentWidth]);

  const isAtMaxHeight = measuredHeight >= maxHeight;

  return {
    measuredHeight,
    isAtMaxHeight,
    containerRef,
    hiddenDivRef,
    remeasureAtCurrentWidth,
  };
}

/**
 * Style props to apply to the hidden measurement div.
 * Must match the textarea's text-affecting styles exactly.
 */
export const HIDDEN_DIV_STYLES: React.CSSProperties = {
  visibility: 'hidden',
  position: 'absolute',
  top: 0,
  left: 0,
  pointerEvents: 'none',
  height: 'auto',
  overflow: 'hidden',
  // Text styles must match the textarea:
  fontSize: '16px',
  lineHeight: '24px',
  fontFamily: 'inherit',
  padding: '1px 4px',
  boxSizing: 'border-box',
  wordWrap: 'break-word',
  whiteSpace: 'pre-wrap',
  letterSpacing: '0',
  borderWidth: 0,
};

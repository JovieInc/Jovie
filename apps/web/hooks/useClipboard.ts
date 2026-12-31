'use client';

/**
 * Reusable clipboard hook with modern API support and fallback.
 * Reduces duplicated clipboard logic across components.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { captureError } from '@/lib/error-tracking';

export type ClipboardStatus = 'idle' | 'success' | 'error';

export interface UseClipboardOptions {
  /** Duration in ms to show success/error status before returning to idle (default: 2000) */
  resetDelay?: number;
  /** Callback when copy succeeds */
  onSuccess?: () => void;
  /** Callback when copy fails */
  onError?: (error: Error) => void;
}

export interface UseClipboardReturn {
  /** Current status of the clipboard operation */
  status: ClipboardStatus;
  /** Whether a copy operation is currently in progress */
  isCopying: boolean;
  /** Whether the last copy was successful */
  isSuccess: boolean;
  /** Whether the last copy failed */
  isError: boolean;
  /** Copy text to clipboard */
  copy: (text: string) => Promise<boolean>;
  /** Reset status to idle */
  reset: () => void;
}

/**
 * Fallback copy method using textarea selection.
 * Used when Clipboard API is not available.
 */
function fallbackCopy(text: string): boolean {
  const focused = document.activeElement;
  let textarea: HTMLTextAreaElement | undefined;
  try {
    textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-999999px';
    textarea.style.top = '-999999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);

    textarea.focus();
    textarea.select();
    const successful = document.execCommand('copy');

    return successful;
  } catch {
    return false;
  } finally {
    textarea?.remove();
    if (focused instanceof HTMLElement && focused.isConnected)
      focused.focus({ preventScroll: true });
  }
}

/**
 * Hook for copying text to clipboard with status management.
 *
 * @example
 * ```tsx
 * const { copy, status, isSuccess } = useClipboard();
 *
 * return (
 *   <button onClick={() => copy('Hello!')}>
 *     {isSuccess ? 'Copied!' : 'Copy'}
 *   </button>
 * );
 * ```
 */
export function useClipboard(
  options: UseClipboardOptions = {}
): UseClipboardReturn {
  const { resetDelay = 2000, onSuccess, onError } = options;

  const [status, setStatus] = useState<ClipboardStatus>('idle');
  const [isCopying, setIsCopying] = useState(false);
  const generation = useRef(0);
  const copying = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      generation.current += 1;
      copying.current = false;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const reset = useCallback(() => {
    generation.current += 1;
    copying.current = false;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setIsCopying(false);
    setStatus('idle');
  }, []);

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      if (copying.current) return false;
      copying.current = true;
      const request = ++generation.current;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setIsCopying(true);
      setStatus('idle');
      let success = false;
      let lastError: Error | null = null;

      try {
        // Try modern Clipboard API first
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          success = true;
        } else {
          // Fall back to textarea selection method
          success = fallbackCopy(text);
        }
      } catch (error) {
        if (request !== generation.current) return false;
        lastError =
          error instanceof Error ? error : new Error('Copy failed (clipboard)');
        // Try fallback if modern API failed
        try {
          success = fallbackCopy(text);
        } catch {
          success = false;
        }
      }

      if (request !== generation.current) return false;
      copying.current = false;
      setIsCopying(false);
      if (success) {
        setStatus('success');
        onSuccess?.();
      } else {
        setStatus('error');
        if (onError) {
          onError(lastError ?? new Error('Copy failed'));
        } else {
          captureError(
            'Failed to copy to clipboard',
            lastError ?? new Error('Copy failed'),
            { text: text.substring(0, 100) } // Include truncated text for context
          );
        }
      }

      // Reset status after delay
      if (resetDelay > 0) {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
        }
        timeoutRef.current = setTimeout(() => {
          if (request === generation.current) setStatus('idle');
        }, resetDelay);
      }

      return success;
    },
    [resetDelay, onSuccess, onError]
  );

  return {
    status,
    isCopying,
    isSuccess: status === 'success',
    isError: status === 'error',
    copy,
    reset,
  };
}

/**
 * Utility function for one-off clipboard copy without React state.
 * Use this when you don't need to track status in UI.
 *
 * @example
 * ```ts
 * const success = await copyToClipboard('Hello!');
 * if (success) {
 *   toast.success('Copied!');
 * }
 * ```
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return fallbackCopy(text);
  } catch {
    try {
      return fallbackCopy(text);
    } catch {
      return false;
    }
  }
}

/** Copies through the browser's own selection copy, which keeps formatting. */
function fallbackCopyRichText(html: string): boolean {
  const focused = document.activeElement;
  const holder = document.createElement('div');
  try {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    holder.append(...parsed.body.childNodes);
    holder.style.position = 'fixed';
    holder.style.left = '-999999px';
    document.body.appendChild(holder);
    const selection = document.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(holder);
    selection.removeAllRanges();
    selection.addRange(range);
    const successful = document.execCommand('copy');
    selection.removeAllRanges();
    return successful;
  } catch {
    return false;
  } finally {
    holder.remove();
    if (focused instanceof HTMLElement && focused.isConnected)
      focused.focus({ preventScroll: true });
  }
}

/**
 * Copy formatted content. A rich editor, such as Gmail's signature box, pastes
 * the formatted version; a plain field gets the text. `copyToClipboard` with
 * markup would paste the code itself.
 */
export async function copyRichTextToClipboard({
  html,
  text,
}: {
  readonly html: string;
  readonly text: string;
}): Promise<boolean> {
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ]);
      return true;
    }
  } catch {
    // Permission or browser support is missing: use the selection copy.
  }
  return fallbackCopyRichText(html);
}

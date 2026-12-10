'use client';

import { PlainButton } from '@jovie/ui';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from '@/components/feedback';
import { RECOVERY_COPY } from './recovery-contract';

/**
 * Generate a short reference ID for errors without a Next.js digest.
 * Uses timestamp + random hex to create a unique, human-readable reference.
 */
export function generateErrorRef(): string {
  const ts = Date.now().toString(36).slice(-4);
  const rand = crypto.randomUUID().slice(0, 4);
  return `ref-${ts}-${rand}`;
}

/**
 * Build a copyable error details string.
 */
export function buildErrorDetails(
  error: (Error & { digest?: string }) | undefined,
  timestamp: Date,
  extra?: Record<string, string>,
  errorRef?: string
): string {
  const id = error?.digest || errorRef || generateErrorRef();
  const lines = [
    `Error ID: ${id}`,
    `Message: ${error?.message || 'Unknown error'}`,
    `Time: ${timestamp.toISOString()}`,
    ...Object.entries(extra ?? {}).map(([k, v]) => `${k}: ${v}`),
    `URL: ${globalThis.location?.href ?? 'N/A'}`,
    `User Agent: ${globalThis.navigator?.userAgent ?? 'N/A'}`,
  ];
  return lines.join('\n');
}

interface ErrorDetailsProps {
  readonly error?: Error & { digest?: string };
  readonly errorRef?: string;
  readonly extraContext?: Record<string, string>;
  /** Keep diagnostic information out of the initial recovery view. */
  readonly collapsible?: boolean;
  /** Render a raw diagnostic only when it adds information beyond the recovery copy. */
  readonly showMessage?: boolean;
}

/**
 * Shared error details section: error ID, timestamp, copy button, and dev info.
 * Used across PageErrorState, ErrorDialog, DashboardErrorFallback, and ErrorBoundary
 * to eliminate copy-pasted code.
 */
export function ErrorDetails({
  error,
  errorRef,
  extraContext,
  collapsible = false,
  showMessage = false,
}: ErrorDetailsProps) {
  const [timestamp] = useState(() => new Date());
  const [localErrorRef] = useState(() =>
    error?.digest || errorRef ? undefined : generateErrorRef()
  );
  const fallbackErrorRef = errorRef || localErrorRef;
  const displayId = error?.digest || fallbackErrorRef;

  const handleCopy = () => {
    const details = buildErrorDetails(
      error,
      timestamp,
      extraContext,
      fallbackErrorRef
    );
    if (!navigator?.clipboard) {
      toast.error('Clipboard not available');
      return;
    }
    navigator.clipboard
      .writeText(details)
      .then(() => {
        toast.success('Copied');
      })
      .catch(() => {
        toast.error('Failed to copy error details');
      });
  };

  const content = (
    <>
      <div className='space-y-2 border-t border-subtle pt-4'>
        {displayId && (
          <p className='text-xs text-quaternary-token text-center'>
            Error ID: {displayId}
          </p>
        )}
        <p className='text-xs text-quaternary-token text-center'>
          Occurred at: {timestamp.toLocaleString()}
        </p>

        <div className='flex justify-center'>
          <PlainButton
            onClick={handleCopy}
            className='inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium text-tertiary-token hover:text-primary-token hover:bg-surface-2 transition-colors duration-normal ease-interactive'
            // ui-casing-allow: recovery action sentence case (Tim, 2026-09-28)
            aria-label='Copy error details to clipboard'
          >
            <Copy className='h-3.5 w-3.5' aria-hidden='true' />
            Copy error details
          </PlainButton>
        </div>
      </div>

      {collapsible && showMessage && error?.message ? (
        <p className='text-center text-xs text-quaternary-token break-words'>
          {error.message}
        </p>
      ) : null}

      {process.env.NODE_ENV === 'development' && error?.message && (
        <div className='mt-4 rounded-md bg-surface-2 p-3'>
          {collapsible ? (
            <p className='text-xs font-medium text-tertiary-token'>
              Developer info
            </p>
          ) : null}
          <pre className='mt-2 overflow-auto text-xs text-quaternary-token whitespace-pre-wrap break-words'>
            {error.message}
            {error.stack && `\n\n${error.stack}`}
          </pre>
        </div>
      )}
    </>
  );

  if (!collapsible) {
    return content;
  }

  return (
    <details className='pt-1 text-left'>
      <summary
        data-focus-treatment='underline-only'
        className='cursor-pointer list-none text-center text-xs text-quaternary-token transition-colors duration-normal ease-interactive hover:text-tertiary-token'
      >
        {RECOVERY_COPY.detailsLabel}
      </summary>
      <div className='pt-3'>{content}</div>
    </details>
  );
}

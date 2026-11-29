'use client';

import { Button, LoadingSkeleton, UpdatingScreen } from '@jovie/ui';
import { type ReactNode, useEffect, useState } from 'react';
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogTitle,
} from '@/components/organisms/Dialog';
import { APP_ROUTES } from '@/constants/routes';
import { DESKTOP_UPDATE_COPY } from '@/data/supportDesktopUpdateCopy';
import type { DesktopUpdatePhase } from '@/lib/desktop/desktop-updates';

export interface DesktopUpdateReleaseNotes {
  readonly summary: string;
  readonly items: readonly string[];
}

type ActionableState = Extract<
  DesktopUpdatePhase,
  { state: 'available' | 'downloading' | 'ready' | 'error' }
>;

export interface DesktopUpdateModalViewProps {
  readonly open: boolean;
  readonly state: ActionableState;
  /** Version being installed; kept through the download, which carries none. */
  readonly version?: string | null;
  readonly notes: DesktopUpdateReleaseNotes | null;
  readonly loading: boolean;
  readonly onDownload: () => void;
  readonly onInstall: () => void;
  readonly onRetry: () => void;
  /** "Later", "Keep Working" and Esc all land here. */
  readonly onLater: () => void;
}

const COPY = DESKTOP_UPDATE_COPY.modal;

// Moves focus to the panel's one focused action as it mounts, so Return
// confirms it. Dialog opening is the explicit user action.
const focusOnMount = (element: HTMLButtonElement | null) => {
  element?.focus();
};

const MB = 1024 * 1024;
function formatDownloadSize(bytes: number): string {
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes > 0 && bytes < 1) return '<1 B';
  return `${Math.round(bytes)} B`;
}

function formatReleaseDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso.slice(0, 10)
    : date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
}

function downloadDetails(
  state: Extract<ActionableState, { state: 'downloading' }>
): ReactNode {
  // Only measured numbers: size once the total is known, speed once the
  // updater has measured one. Nothing is invented before then.
  const size =
    state.totalBytes > 0
      ? COPY.transferred(
          formatDownloadSize(state.transferredBytes),
          formatDownloadSize(state.totalBytes)
        )
      : null;
  const speed =
    state.bytesPerSecond > 0
      ? COPY.speed(formatDownloadSize(state.bytesPerSecond))
      : null;
  if (!size && !speed) return null;
  return (
    <>
      {size ? <span className='tabular-nums'>{size}</span> : null}
      {size && speed ? <span aria-hidden='true'>·</span> : null}
      {speed ? <span className='tabular-nums'>{speed}</span> : null}
    </>
  );
}

function ReleaseNotes({
  state,
  notes,
  loading,
}: {
  readonly state: Extract<ActionableState, { state: 'available' }>;
  readonly notes: DesktopUpdateReleaseNotes | null;
  readonly loading: boolean;
}) {
  return (
    <DialogBody
      data-testid='desktop-update-notes'
      // JOV-9023: settled content sizes the body; only the loading skeleton
      // reserves the fixed scroll region so the panel does not resize while
      // notes arrive.
      className={
        loading
          ? 'mt-0 h-48 w-full overflow-y-auto text-left'
          : 'mt-0 max-h-48 w-full overflow-y-auto text-left'
      }
      tabIndex={0}
    >
      {loading ? (
        <div aria-hidden='true'>
          <LoadingSkeleton lines={3} height='h-3' />
        </div>
      ) : notes && (notes.summary || notes.items.length) ? (
        <div className='space-y-2'>
          <h3 className='text-balance text-2xs font-medium tracking-wide text-tertiary-token'>
            {COPY.notesHeading}
          </h3>
          {notes.summary ? (
            <p className='text-app leading-relaxed text-secondary-token'>
              {notes.summary}
            </p>
          ) : null}
          {notes.items.length > 0 ? (
            <ul className='list-disc space-y-1 pl-4 text-app leading-relaxed text-secondary-token marker:text-tertiary-token'>
              {notes.items.map(item => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <a
          href={state.notesUrl}
          target='_blank'
          rel='noreferrer'
          className='block text-center text-app text-secondary-token underline underline-offset-2 hover:text-primary-token'
        >
          {COPY.notesFallbackLabel}
        </a>
      )}
    </DialogBody>
  );
}

/**
 * The Mac splash composition, through the shared UpdatingScreen: one still,
 * muted O, a centered title and line of copy, one hairline of progress and
 * the actions. The build ID never reaches the headline; the O carries it as
 * a tooltip.
 */
export function DesktopUpdateModalView({
  open,
  state,
  version = null,
  notes,
  loading,
  onDownload,
  onInstall,
  onRetry,
  onLater,
}: DesktopUpdateModalViewProps) {
  const shownVersion =
    (state.state === 'available' || state.state === 'ready'
      ? state.version
      : version) ?? undefined;

  if (state.state === 'downloading') {
    return (
      <Dialog open={open} onClose={onLater} size='sm'>
        <UpdatingScreen
          layout='embedded'
          markTitle={shownVersion}
          title={
            <DialogTitle className='text-center'>
              {COPY.downloadingTitle}
            </DialogTitle>
          }
          description={
            <DialogDescription className='text-center'>
              {COPY.downloadingDescription}
            </DialogDescription>
          }
          progress={state.totalBytes > 0 ? state.percent : undefined}
          progressLabel={COPY.progressLabel}
          details={downloadDetails(state)}
          actions={
            <>
              <Button variant='ghost' asChild>
                <a href={APP_ROUTES.DOWNLOAD} target='_blank' rel='noreferrer'>
                  {COPY.manualDownloadAction}
                </a>
              </Button>
              {/* Hiding never cancels the download; focus stays here. */}
              <Button variant='primary' onClick={onLater} ref={focusOnMount}>
                {COPY.keepWorkingAction}
              </Button>
            </>
          }
        />
      </Dialog>
    );
  }

  // One primary action per screen: each state contributes at most one.
  const primary =
    state.state === 'available'
      ? { label: COPY.downloadAction, onClick: onDownload }
      : state.state === 'ready'
        ? { label: COPY.restartAction, onClick: onInstall }
        : state.retryable
          ? { label: COPY.retryAction, onClick: onRetry }
          : null;

  const title =
    state.state === 'available'
      ? COPY.availableTitle
      : state.state === 'ready'
        ? COPY.readyTitle
        : COPY.errorTitle;

  const description =
    state.state === 'available'
      ? state.releaseDate
        ? COPY.released(formatReleaseDate(state.releaseDate))
        : null
      : state.state === 'ready'
        ? COPY.readyDescription
        : state.retryable
          ? COPY.errorDescription
          : COPY.errorFinalDescription;

  return (
    <Dialog open={open} onClose={onLater} size='sm'>
      <UpdatingScreen
        layout='embedded'
        state={state.state}
        markTitle={shownVersion}
        title={<DialogTitle className='text-center'>{title}</DialogTitle>}
        description={
          description ? (
            <DialogDescription className='text-center'>
              {description}
            </DialogDescription>
          ) : null
        }
        progressLabel={COPY.progressLabel}
        actions={
          <>
            <Button variant='ghost' onClick={onLater}>
              {COPY.laterAction}
            </Button>
            {primary ? (
              // Focus the one primary action so Return confirms it.
              <Button
                variant='primary'
                onClick={primary.onClick}
                ref={focusOnMount}
              >
                {primary.label}
              </Button>
            ) : null}
          </>
        }
      >
        {state.state === 'available' ? (
          <ReleaseNotes state={state} notes={notes} loading={loading} />
        ) : null}
      </UpdatingScreen>
    </Dialog>
  );
}

function useReleaseNotes(version: string | null, enabled: boolean) {
  const [result, setResult] = useState<{
    version: string;
    notes: DesktopUpdateReleaseNotes | null;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !version) return;
    let cancelled = false;
    fetch(
      `/api/desktop-updates/release-notes?version=${encodeURIComponent(version)}`
    )
      .then(res => (res.ok ? res.json() : null))
      .then((body: { summary?: string; items?: readonly string[] } | null) => {
        if (cancelled) return;
        setResult({
          version,
          notes:
            body && (body.summary || (body.items?.length ?? 0) > 0)
              ? { summary: body.summary ?? '', items: body.items ?? [] }
              : null,
        });
      })
      .catch(() => {
        if (!cancelled) setResult({ version, notes: null });
      });
    return () => {
      cancelled = true;
    };
  }, [version, enabled]);

  return {
    notes: result?.version === version ? result.notes : null,
    loading: enabled && Boolean(version) && result?.version !== version,
  };
}

export function DesktopUpdateModal({
  open,
  state,
  onDownload,
  onInstall,
  onRetry,
  onLater,
}: {
  readonly open: boolean;
  readonly state: DesktopUpdatePhase;
  readonly onDownload: () => void;
  readonly onInstall: () => void;
  readonly onRetry: () => void;
  readonly onLater: () => void;
}) {
  const version = state.state === 'available' ? state.version : null;
  const { notes, loading } = useReleaseNotes(version, open);
  // The download phase carries no version; keep the one the user accepted.
  const [lastVersion, setLastVersion] = useState<string | null>(null);
  const knownVersion =
    state.state === 'available' || state.state === 'ready'
      ? state.version
      : null;
  useEffect(() => {
    if (knownVersion) setLastVersion(knownVersion);
  }, [knownVersion]);

  if (
    state.state !== 'available' &&
    state.state !== 'downloading' &&
    state.state !== 'ready' &&
    state.state !== 'error'
  ) {
    return null;
  }

  return (
    <DesktopUpdateModalView
      open={open}
      state={state}
      version={lastVersion}
      notes={notes}
      loading={loading}
      onDownload={onDownload}
      onInstall={onInstall}
      onRetry={onRetry}
      onLater={onLater}
    />
  );
}

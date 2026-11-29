'use client';

import { Button, LoadingSkeleton, ProgressBar } from '@jovie/ui';
import { type ReactNode, useEffect, useState } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import {
  Dialog,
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

/**
 * The Mac splash composition (apps/desktop buildDesktopShellHtml and the boot
 * splash): one muted 32px O on the canvas, a centered title and line of copy,
 * one hairline of progress, and pill actions. The build ID never reaches the
 * headline; the O carries it as a tooltip.
 */
function SplashPanel({
  version,
  title,
  description,
  children,
  actions,
}: {
  readonly version: string | null;
  readonly title: string;
  readonly description: string | null;
  readonly children?: ReactNode;
  readonly actions: ReactNode;
}) {
  return (
    <div
      data-slot='desktop-update-splash'
      className='flex flex-col items-center gap-4 px-2 pt-4 pb-2 text-center'
    >
      <span
        className='inline-flex'
        title={version ?? undefined}
        data-update-version={version ?? undefined}
      >
        <BrandLogo size='splash' tone='muted' aria-hidden />
      </span>
      {/* State changes are announced; progress numbers stay outside. */}
      <div
        role='status'
        aria-live='polite'
        aria-atomic='true'
        className='grid w-full justify-items-center gap-2'
      >
        <DialogTitle className='text-base font-semibold tracking-tight text-balance'>
          {title}
        </DialogTitle>
        {description ? (
          <DialogDescription className='max-w-xs text-app leading-relaxed text-secondary-token text-pretty'>
            {description}
          </DialogDescription>
        ) : null}
      </div>
      {children}
      <div className='flex min-h-9 w-full flex-wrap items-center justify-center gap-2.5 pt-2'>
        {actions}
      </div>
    </div>
  );
}

function DownloadReadout({
  state,
}: {
  readonly state: Extract<ActionableState, { state: 'downloading' }>;
}) {
  const known = state.totalBytes > 0;
  const percent = known
    ? Math.min(100, Math.max(0, Math.round(state.percent)))
    : undefined;
  const parts: ReactNode[] = [];
  if (known) {
    parts.push(
      <span key='size' className='tabular-nums'>
        {COPY.transferred(
          formatDownloadSize(state.transferredBytes),
          formatDownloadSize(state.totalBytes)
        )}
      </span>
    );
  }
  // Speed only once the updater has measured one; never a placeholder.
  if (state.bytesPerSecond > 0) {
    parts.push(
      <span key='speed' className='tabular-nums'>
        {COPY.speed(formatDownloadSize(state.bytesPerSecond))}
      </span>
    );
  }
  if (percent !== undefined) {
    parts.push(
      <span key='percent' className='tabular-nums'>
        {`${percent}%`}
      </span>
    );
  }

  return (
    <div className='grid w-full justify-items-center gap-3 pt-2'>
      {/* The splash's one grey hairline; the measured share fills it. */}
      <ProgressBar
        value={percent}
        aria-label={COPY.progressLabel}
        className='w-40'
        trackClassName='h-px rounded-none bg-(--color-border-strong)'
        fillClassName='rounded-none bg-(--color-text-secondary-token)'
      />
      <div className='flex min-h-4 flex-wrap items-center justify-center gap-x-2 text-2xs text-tertiary-token'>
        {parts.flatMap((part, index) =>
          index === 0
            ? [part]
            : [
                <span key={`dot-${index}`} aria-hidden='true'>
                  ·
                </span>,
                part,
              ]
        )}
      </div>
    </div>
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
    <div
      data-testid='desktop-update-notes'
      // JOV-9023: settled content sizes the region; only the loading
      // skeleton reserves the fixed height so the panel does not resize
      // while notes arrive.
      className={
        loading
          ? 'h-48 w-full overflow-y-auto text-left'
          : 'max-h-48 w-full overflow-y-auto text-left'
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
        <p className='text-center'>
          <a
            href={state.notesUrl}
            target='_blank'
            rel='noreferrer'
            className='text-app text-secondary-token underline underline-offset-2 hover:text-primary-token'
          >
            {COPY.notesFallbackLabel}
          </a>
        </p>
      )}
    </div>
  );
}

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
    state.state === 'available' || state.state === 'ready'
      ? state.version
      : version;

  if (state.state === 'downloading') {
    return (
      <Dialog open={open} onClose={onLater} size='sm' className='bg-base'>
        <SplashPanel
          version={shownVersion}
          title={COPY.downloadingTitle}
          description={COPY.downloadingDescription}
          actions={
            <>
              <Button variant='ghost' size='sm' asChild>
                <a href={APP_ROUTES.DOWNLOAD} target='_blank' rel='noreferrer'>
                  {COPY.manualDownloadAction}
                </a>
              </Button>
              {/* Hiding never cancels the download; focus stays here. */}
              <Button
                variant='primary'
                size='sm'
                onClick={onLater}
                ref={focusOnMount}
              >
                {COPY.keepWorkingAction}
              </Button>
            </>
          }
        >
          <DownloadReadout state={state} />
        </SplashPanel>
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
    <Dialog open={open} onClose={onLater} size='sm' className='bg-base'>
      <SplashPanel
        version={shownVersion}
        title={title}
        description={description}
        actions={
          <>
            <Button variant='ghost' size='sm' onClick={onLater}>
              {COPY.laterAction}
            </Button>
            {primary ? (
              // Focus the one primary action so Return confirms it.
              <Button
                variant='primary'
                size='sm'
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
      </SplashPanel>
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

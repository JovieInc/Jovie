'use client';

import { Button } from '@jovie/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import { toast } from '@/components/feedback';
import { DspQuietRow } from '@/components/molecules/inspector';
import type {
  PlacementImportPreview,
  PlacementImportResult,
  ReleaseVideoPlacementsView,
} from '@/lib/library/creator-placements/types';

const panelCopy = 'system-b-library-drawer-panel-copy';
const placementsEndpoint = '/api/library/creator-placements';
const unmatchedValue = '';

const matchLabel: Record<
  PlacementImportPreview['songs'][number]['match'],
  string
> = {
  isrc: 'ISRC match',
  exact_title: 'Title match, confirm',
  ambiguous: 'Several editions, choose one',
  none: 'No match in your catalog',
};

function formatDate(value: string | null): string | null {
  if (!value) return null;
  return new Date(value).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function count(value: number, noun: string): string {
  return `${value.toLocaleString()} ${noun}${value === 1 ? '' : 's'}`;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

async function readJson<T>(
  response: Response
): Promise<T & { error?: string }> {
  return (await response.json().catch(() => ({}))) as T & { error?: string };
}

function PlacementImporter({
  profileId,
  disabled,
  onImported,
}: {
  readonly profileId: string;
  readonly disabled: boolean;
  readonly onImported: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [preview, setPreview] = useState<PlacementImportPreview | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [observedOn, setObservedOn] = useState(todayIsoDate);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setCsvText(null);
    setPreview(null);
    setMappings({});
    if (inputRef.current) inputRef.current.value = '';
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const response = await fetch(placementsEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'preview',
          creatorProfileId: profileId,
          csvText: text,
        }),
      });
      const result = await readJson<{ preview?: PlacementImportPreview }>(
        response
      );
      if (!response.ok || !result.preview) {
        throw new Error(result.error ?? 'The export could not be read');
      }
      setCsvText(text);
      setPreview(result.preview);
      setMappings(
        Object.fromEntries(
          result.preview.songs
            .filter(song => song.suggestedRecordingId)
            .map(song => [song.songKey, song.suggestedRecordingId as string])
        )
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Import failed');
      reset();
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!csvText) return;
    setBusy(true);
    try {
      const response = await fetch(placementsEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'import',
          creatorProfileId: profileId,
          csvText,
          observedAt: `${observedOn}T00:00:00Z`,
          mappings: Object.fromEntries(
            Object.entries(mappings).filter(([, id]) => id !== unmatchedValue)
          ),
        }),
      });
      const result = await readJson<{ result?: PlacementImportResult }>(
        response
      );
      if (!response.ok || !result.result) {
        throw new Error(result.error ?? 'Import failed');
      }
      toast.success(
        `Imported ${count(result.result.placementCount, 'placement')} across ${count(result.result.uniqueVideoCount, 'video')}`
      );
      reset();
      onImported();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  const recordingTitle = new Map(
    preview?.recordings.map(recording => [recording.id, recording.title]) ?? []
  );
  const confirmedCount = Object.values(mappings).filter(Boolean).length;
  const rejectedCount = Object.values(preview?.rejected ?? {}).reduce(
    (sum, count) => sum + (count ?? 0),
    0
  );

  return (
    <div className='space-y-2' data-testid='creator-placements-importer'>
      <input
        ref={inputRef}
        type='file'
        accept='.csv,text/csv'
        className='sr-only'
        aria-label='Thematic Export CSV'
        onChange={event => void choose(event.target.files?.[0])}
      />
      {preview ? (
        <div className='space-y-2'>
          <p className={`${panelCopy} text-secondary-token`}>
            {count(preview.placementRowCount, 'video row')},{' '}
            {count(preview.uniqueVideoCount, 'video')}
            {rejectedCount > 0
              ? `, ${count(rejectedCount, 'row')} skipped`
              : ''}
            . Confirm the recording for each title.
          </p>
          {preview.songs.map(song => {
            const candidates = new Set(song.candidateRecordingIds);
            return (
              <label key={song.songKey} className='block space-y-1'>
                <span className={`${panelCopy} flex justify-between gap-2`}>
                  <span className='truncate text-primary-token'>
                    {song.songTitle}
                  </span>
                  <span className='shrink-0 text-tertiary-token'>
                    {count(song.uniqueVideoCount, 'video')} ·{' '}
                    {matchLabel[song.match]}
                  </span>
                </span>
                <select
                  className='h-8 w-full rounded-md border border-subtle bg-surface-0 px-2 text-xs text-primary-token'
                  value={mappings[song.songKey] ?? unmatchedValue}
                  disabled={busy}
                  onChange={event =>
                    setMappings(current => ({
                      ...current,
                      [song.songKey]: event.target.value,
                    }))
                  }
                >
                  <option value={unmatchedValue}>Leave unmatched</option>
                  {[...preview.recordings]
                    .sort(
                      (a, b) =>
                        Number(candidates.has(b.id)) -
                        Number(candidates.has(a.id))
                    )
                    .map(recording => (
                      <option key={recording.id} value={recording.id}>
                        {recordingTitle.get(recording.id)}
                        {recording.isrc ? ` · ${recording.isrc}` : ''}
                      </option>
                    ))}
                </select>
              </label>
            );
          })}
          <label
            className={`${panelCopy} flex items-center justify-between gap-2`}
          >
            <span className='text-secondary-token'>Observed on</span>
            <input
              type='date'
              value={observedOn}
              max={todayIsoDate()}
              disabled={busy}
              onChange={event => setObservedOn(event.target.value)}
              className='h-8 rounded-md border border-subtle bg-surface-0 px-2 text-xs text-primary-token'
            />
          </label>
          <div className='flex justify-end gap-2'>
            <Button
              type='button'
              size='sm'
              variant='ghost'
              disabled={busy}
              onClick={reset}
            >
              Cancel
            </Button>
            <Button
              type='button'
              size='sm'
              variant='secondary'
              disabled={disabled || busy || confirmedCount === 0 || !observedOn}
              onClick={() => void confirm()}
            >
              Import {confirmedCount}{' '}
              {confirmedCount === 1 ? 'title' : 'titles'}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type='button'
          size='sm'
          variant='secondary'
          disabled={disabled || busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? 'Reading export…' : 'Import Thematic CSV'}
        </Button>
      )}
    </div>
  );
}

export function CreatorPlacementsPanel({
  profileId,
  releaseId,
  disabled,
  closedTabIndex,
}: {
  readonly profileId: string | null;
  readonly releaseId: string;
  readonly disabled: boolean;
  readonly closedTabIndex?: number;
}) {
  const [view, setView] = useState<ReleaseVideoPlacementsView | null>(null);
  const [loadState, setLoadState] = useState<
    'loading' | 'loaded' | 'missing' | 'error'
  >('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey(key => key + 1), []);

  useEffect(() => {
    if (!profileId || disabled) return;
    const abortController = new AbortController();
    setLoadState('loading');
    fetch(
      `${placementsEndpoint}?${new URLSearchParams({ creatorProfileId: profileId, releaseId })}`,
      { signal: abortController.signal }
    )
      .then(async response => {
        if (response.status === 404) {
          setLoadState('missing');
          return;
        }
        const result = await readJson<{
          placements?: ReleaseVideoPlacementsView;
        }>(response);
        if (!response.ok || !result.placements) throw new Error('load failed');
        setView(result.placements);
        setLoadState('loaded');
      })
      .catch(error => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          setLoadState('error');
        }
      });
    return () => abortController.abort();
  }, [disabled, profileId, releaseId, reloadKey]);

  if (!profileId || loadState === 'missing') return null;

  return (
    <div className='space-y-3' data-testid='library-drawer-creator-placements'>
      {loadState === 'loaded' && view ? (
        <>
          {view.placementCount === 0 ? (
            <p className={`${panelCopy} text-tertiary-token`}>
              No creator videos imported yet. Import a Thematic export to see
              which videos use these recordings.
            </p>
          ) : (
            <p className={`${panelCopy} text-secondary-token`}>
              {count(view.uniqueVideoCount, 'video')} from{' '}
              {count(view.uniqueChannelCount, 'channel')}
              {view.repeatChannelCount > 0
                ? ` (${view.repeatChannelCount} with more than one)`
                : ''}
              . Reported by Thematic, last observed{' '}
              {formatDate(view.lastObservedAt)}.
            </p>
          )}
          {view.recordings
            .filter(recording => recording.placements.length > 0)
            .map(recording => (
              <div key={recording.recordingId} className='space-y-1'>
                <p className={`${panelCopy} text-primary-token`}>
                  {recording.title} · {recording.placements.length}{' '}
                  {recording.placements.length === 1 ? 'video' : 'videos'}
                </p>
                {recording.placements.slice(0, 25).map(placement => (
                  <div key={placement.id}>
                    <DspQuietRow
                      label={[
                        placement.videoTitle ?? placement.platformVideoId,
                        placement.channelName,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      href={placement.videoUrl}
                      closedTabIndex={closedTabIndex}
                      icon={
                        <ProviderIcon
                          provider='youtube'
                          className='h-3.5 w-3.5'
                        />
                      }
                    />
                    <p className='system-b-library-status-bar pl-6 text-tertiary-token'>
                      {placement.viewCount == null
                        ? 'Video views not reported'
                        : `${placement.viewCount.toLocaleString()} video views on ${formatDate(placement.viewCountObservedAt)}`}
                      {placement.availability === 'unavailable'
                        ? ' · Removed or private'
                        : ''}
                    </p>
                  </div>
                ))}
              </div>
            ))}
        </>
      ) : (
        <p
          className={`${panelCopy} ${loadState === 'error' ? 'text-error' : 'text-secondary-token'}`}
        >
          {loadState === 'error'
            ? 'Creator videos could not be loaded.'
            : 'Loading creator videos…'}
        </p>
      )}
      <PlacementImporter
        profileId={profileId}
        disabled={disabled}
        onImported={reload}
      />
    </div>
  );
}

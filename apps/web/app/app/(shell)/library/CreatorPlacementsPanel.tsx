'use client';

import { Button } from '@jovie/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import { CatalogPicker } from '@/components/features/library/CatalogPicker';
import { toast } from '@/components/feedback';
import {
  DspQuietRow,
  InspectorSection,
} from '@/components/molecules/inspector';
import type {
  PlacementImportPreview,
  PlacementImportResult,
  ReleaseVideoPlacementsView,
} from '@/lib/library/creator-placements/types';
import { REALTIME_CACHE } from '@/lib/queries/cache-strategies';
import { FetchError, fetchWithTimeout } from '@/lib/queries/fetch';

const panelCopy = 'system-b-library-drawer-panel-copy';
const placementsEndpoint = '/api/library/creator-placements';
const unmatchedLabel = 'Leave unmatched';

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

function postPlacements<T>(body: Record<string, unknown>): Promise<T> {
  return fetchWithTimeout<T>(placementsEndpoint, {
    method: 'POST',
    timeout: 120_000,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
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

  const reset = () => {
    setCsvText(null);
    setPreview(null);
    setMappings({});
    if (inputRef.current) inputRef.current.value = '';
  };

  const previewMutation = useMutation({
    mutationFn: async (file: File) => {
      const text = await file.text();
      const result = await postPlacements<{ preview: PlacementImportPreview }>({
        mode: 'preview',
        creatorProfileId: profileId,
        csvText: text,
      });
      return { text, preview: result.preview };
    },
    onSuccess: ({ text, preview: next }) => {
      setCsvText(text);
      setPreview(next);
      setMappings(
        Object.fromEntries(
          next.songs
            .filter(song => song.suggestedRecordingId)
            .map(song => [song.songKey, song.suggestedRecordingId as string])
        )
      );
    },
    onError: error => {
      toast.error(errorMessage(error, 'The export could not be read'));
      reset();
    },
  });

  const importMutation = useMutation({
    mutationFn: (text: string) =>
      postPlacements<{ result: PlacementImportResult }>({
        mode: 'import',
        creatorProfileId: profileId,
        csvText: text,
        observedAt: `${observedOn}T00:00:00Z`,
        mappings: Object.fromEntries(
          Object.entries(mappings).filter(([, id]) => id !== unmatchedValue)
        ),
      }),
    onSuccess: ({ result }) => {
      toast.success(
        `Imported ${count(result.placementCount, 'placement')} across ${count(result.uniqueVideoCount, 'video')}`
      );
      reset();
      onImported();
    },
    onError: error => toast.error(errorMessage(error, 'Import failed')),
  });

  const busy = previewMutation.isPending || importMutation.isPending;
  const choose = (file: File | undefined) => {
    if (file) previewMutation.mutate(file);
  };
  const confirm = () => {
    if (csvText) importMutation.mutate(csvText);
  };

  const confirmedCount = Object.values(mappings).filter(Boolean).length;
  const rejectedCount = Object.values(preview?.rejected ?? {}).reduce(
    (sum, count) => (count == null ? sum : sum + count),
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
        onChange={event => choose(event.target.files?.[0])}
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
            const { songTitle } = song;
            const candidates = new Set(song.candidateRecordingIds);
            return (
              <label
                htmlFor={`match-${profileId}-${encodeURIComponent(song.songKey)}`}
                key={song.songKey}
                className='block space-y-1'
              >
                <span className={`${panelCopy} flex justify-between gap-2`}>
                  <span className='truncate text-primary-token'>
                    {songTitle}
                  </span>
                  <span className='shrink-0 text-tertiary-token'>
                    {count(song.uniqueVideoCount, 'video')} ·{' '}
                    {matchLabel[song.match]}
                  </span>
                </span>
                <CatalogPicker
                  id={`match-${profileId}-${encodeURIComponent(song.songKey)}`}
                  label={`Match for ${songTitle}`}
                  disabled={busy}
                  value={mappings[song.songKey] || 'unmatched'}
                  placeholder={unmatchedLabel}
                  onValueChange={id =>
                    setMappings(current => ({
                      ...current,
                      [song.songKey]: id === 'unmatched' ? unmatchedValue : id,
                    }))
                  }
                  options={[
                    { value: 'unmatched', label: unmatchedLabel },
                    ...[...preview.recordings]
                      .sort(
                        (a, b) =>
                          Number(candidates.has(b.id)) -
                          Number(candidates.has(a.id))
                      )
                      .map(recording => ({
                        value: recording.id,
                        label: recording.isrc
                          ? `${recording.title} · ${recording.isrc}`
                          : recording.title,
                      })),
                  ]}
                />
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
              onClick={confirm}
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
  const client = useQueryClient();
  const queryKey = [
    'library-creator-placements',
    profileId,
    releaseId,
  ] as const;
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      try {
        const result = await fetchWithTimeout<{
          placements: ReleaseVideoPlacementsView;
        }>(
          `${placementsEndpoint}?${new URLSearchParams({ creatorProfileId: profileId ?? '', releaseId })}`,
          { signal, timeout: 30_000 }
        );
        return result.placements;
      } catch (error) {
        if (error instanceof FetchError && error.status === 404) return null;
        throw error;
      }
    },
    ...REALTIME_CACHE,
    retry: false,
    refetchOnWindowFocus: false,
    enabled: Boolean(profileId) && !disabled,
  });
  const view = query.data ?? null;
  const loadState = query.isError
    ? 'error'
    : query.isSuccess
      ? view
        ? 'loaded'
        : 'missing'
      : 'loading';
  const reload = () => void client.invalidateQueries({ queryKey });

  if (!profileId || loadState === 'missing' || loadState === 'loading')
    return null;
  const importer = (
    <PlacementImporter
      profileId={profileId}
      disabled={disabled}
      onImported={reload}
    />
  );
  if (view?.placementCount === 0) return importer;

  return (
    <InspectorSection
      title='Creator videos'
      className='space-y-3'
      data-testid='library-drawer-creator-placements'
    >
      {loadState === 'loaded' && view ? (
        <>
          <p className={`${panelCopy} text-secondary-token`}>
            {count(view.uniqueVideoCount, 'video')} from{' '}
            {count(view.uniqueChannelCount, 'channel')}
            {view.repeatChannelCount > 0
              ? ` (${view.repeatChannelCount} with more than one)`
              : ''}
            . Reported by Thematic, last observed{' '}
            {formatDate(view.lastObservedAt)}.
          </p>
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
      {importer}
    </InspectorSection>
  );
}

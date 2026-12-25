'use client';

// @coverage-via apps/web/tests/components/organisms/release-sidebar/TrackSidebar.test.tsx
import { type CommonDropdownItem, PlainButton } from '@jovie/ui';
import { Check, Copy, ExternalLink, Pause, Play, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SeekBar } from '@/components/atoms/SeekBar';
import { toast } from '@/components/feedback';
import {
  DrawerBackButton,
  DrawerEditableTextField,
  DrawerSurfaceCard,
  EntityHeaderThumbnail,
  ShareableLinkRow,
} from '@/components/molecules/drawer';
import { EntityHeader } from '@/components/molecules/drawer/EntityHeader';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import {
  InspectorEmpty,
  InspectorRow,
  InspectorSection,
  InspectorShell,
  type InspectorTabId,
  LIBRARY_INSPECTOR_TABS,
} from '@/components/molecules/inspector';
import { previewSourceLabel } from '@/lib/discography/preview-source-label';
import type { TrackTags } from '@/lib/discography/track-tags';
import type {
  PreviewSource,
  PreviewVerification,
  ProviderConfidence,
  ProviderConfidenceSummary,
  ProviderKey,
} from '@/lib/discography/types';
import { requestReleaseCopy } from '@/lib/library/artist-copy';
import { resolveItemLink } from '@/lib/library/item-link';
import { formatDuration } from '@/lib/utils/formatDuration';
import { TrackTagRows } from './TrackMetaSummary';
import { TrackPlatformLinksSection } from './TrackPlatformLinksSection';
import { partitionProvidersByConfidence } from './track-provider-confidence';
import { useTrackAudioPlayer } from './useTrackAudioPlayer';
import { useTrackTagEditor } from './useTrackTagEditor';

export interface TrackSidebarData {
  profileId?: string;
  recordingId?: string;
  tags?: TrackTags;
  id: string;
  title: string;
  slug: string;
  smartLinkPath: string;
  trackNumber: number;
  discNumber: number;
  durationMs: number | null;
  isrc: string | null;
  isExplicit: boolean;
  previewUrl: string | null;
  audioUrl: string | null;
  audioFormat: string | null;
  lyrics?: string | null;
  previewSource?: PreviewSource;
  previewVerification?: PreviewVerification;
  providerConfidenceSummary?: ProviderConfidenceSummary;
  providers: Array<{
    key: ProviderKey;
    label: string;
    url: string;
    confidence?: ProviderConfidence;
  }>;
  releaseTitle: string;
  releaseArtworkUrl?: string | null;
  releaseId: string;
}

export interface TrackSidebarProps {
  readonly track: TrackSidebarData | null;
  readonly futureAccessBlocked?: boolean;
  readonly isOpen: boolean;
  readonly width?: number;
  readonly onClose: () => void;
  readonly onBackToRelease?: (releaseId: string) => void;
}

function getPreviewStatusLabel(
  previewVerification: PreviewVerification | undefined
): string {
  switch (previewVerification) {
    case 'verified':
      return 'Verified Preview';
    case 'fallback':
      return 'Fallback Preview';
    case 'unknown':
      return 'Preview Unverified';
    case 'missing':
    default:
      return 'Preview Not Checked';
  }
}

function getPlaybackAnnouncement(params: {
  title: string | null | undefined;
  playbackStatus: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  isActiveTrack: boolean;
  isPlaying: boolean;
}): string {
  if (params.playbackStatus === 'error') {
    return 'Preview unavailable.';
  }

  if (!params.title || !params.isActiveTrack) {
    return '';
  }

  if (params.isPlaying) {
    return `Now playing ${params.title}.`;
  }

  if (params.playbackStatus === 'paused') {
    return `Paused ${params.title}.`;
  }

  return '';
}

export function TrackSidebar({
  track,
  futureAccessBlocked,
  isOpen,
  width,
  onClose,
  onBackToRelease,
}: TrackSidebarProps) {
  const editor = useTrackTagEditor(track);
  const [isSmartLinkCopied, setIsSmartLinkCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTabId>('details');
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { playbackState, toggleTrack, seek, onError } = useTrackAudioPlayer();

  useEffect(() => {
    const copyRef = copyTimeoutRef;
    return () => {
      if (copyRef.current) clearTimeout(copyRef.current);
    };
  }, []);

  useEffect(() => {
    setIsSmartLinkCopied(false);
    setActiveTab('details');
  }, [track?.id]);

  const copyTrack = useCallback(async () => {
    if (!track) return;
    const url =
      track.profileId && track.releaseId
        ? await requestReleaseCopy({
            profileId: track.profileId,
            releaseId: track.releaseId,
            title: track.title,
            path: track.smartLinkPath,
          })
        : resolveItemLink(track.smartLinkPath)?.plain;
    if (!url) throw new Error('Track unavailable');
    await navigator.clipboard.writeText(url);
  }, [track]);
  const smartLinkUrl = track
    ? (resolveItemLink(track.smartLinkPath)?.plain ?? '')
    : '';

  const showSmartLinkCopied = useCallback(() => {
    toast.success('Track link copied');
    setIsSmartLinkCopied(true);
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = setTimeout(
      () => setIsSmartLinkCopied(false),
      2000
    );
  }, []);

  const handleCopySmartLink = useCallback(() => {
    if (!smartLinkUrl) return;
    copyTrack().then(
      () => {
        showSmartLinkCopied();
      },
      () => toast.error('Failed to copy link')
    );
  }, [showSmartLinkCopied, smartLinkUrl, copyTrack]);

  const handleBackToRelease = useCallback(() => {
    if (track?.releaseId && onBackToRelease) {
      onBackToRelease(track.releaseId);
    }
  }, [track, onBackToRelease]);

  const streamingProviders = track?.providers.filter(p => p.url) ?? [];
  const { canonicalProviders, fallbackProviders, unverifiedProviders } =
    partitionProvidersByConfidence(streamingProviders);
  const unresolvedProviders =
    track?.providerConfidenceSummary?.unresolvedProviders ?? [];

  const trackActionItems = useMemo<CommonDropdownItem[]>(() => {
    if (!track || futureAccessBlocked) return [];
    return [
      {
        type: 'action',
        id: 'copy-track-link',
        label: isSmartLinkCopied ? 'Copied!' : 'Copy Track Link',
        icon: isSmartLinkCopied ? (
          <Check className='h-4 w-4' />
        ) : (
          <Copy className='h-4 w-4' />
        ),
        onClick: handleCopySmartLink,
      },
      {
        type: 'action',
        id: 'open-track-link',
        label: 'Open Track Link',
        icon: <ExternalLink className='h-4 w-4' />,
        onClick: () => {
          if (track.smartLinkPath) {
            globalThis.open(smartLinkUrl, '_blank', 'noopener,noreferrer');
          }
        },
      },
    ];
  }, [
    track,
    futureAccessBlocked,
    isSmartLinkCopied,
    handleCopySmartLink,
    smartLinkUrl,
  ]);

  const playableUrl = track?.audioUrl ?? track?.previewUrl ?? null;
  const isThisTrack = playbackState.activeTrackId === track?.id;
  const isPlaying = isThisTrack && playbackState.isPlaying;
  const currentTime = isThisTrack ? playbackState.currentTime : 0;
  const duration = isThisTrack ? playbackState.duration : 0;
  const liveAnnouncement = getPlaybackAnnouncement({
    title: track?.title,
    playbackStatus: playbackState.playbackStatus,
    isActiveTrack: isThisTrack,
    isPlaying,
  });

  useEffect(() => {
    return onError(reason => {
      if (!track || playbackState.activeTrackId !== track.id) return;

      if (reason === 'missing_source') {
        toast.error('Preview unavailable');
        return;
      }

      toast.error('Preview unavailable');
    });
  }, [onError, playbackState.activeTrackId, track]);

  const handleTogglePlayback = useCallback(() => {
    if (!track || !playableUrl) return;

    toggleTrack({
      id: track.id,
      title: track.title,
      audioUrl: playableUrl,
      releaseId: track.releaseId,
      releaseTitle: track.releaseTitle,
      artworkUrl: track.releaseArtworkUrl,
      hasLyrics: Boolean(track.lyrics?.trim()),
    }).catch(() => {});
  }, [playableUrl, toggleTrack, track]);

  let trackLabel: string;
  if (!track) {
    trackLabel = '';
  } else if (track.discNumber > 1) {
    trackLabel = `${track.discNumber}-${track.trackNumber}`;
  } else {
    trackLabel = String(track.trackNumber);
  }

  return (
    <InspectorShell
      isOpen={isOpen}
      width={width}
      ariaLabel='Track details'
      contextMenuItems={trackActionItems}
      testId='track-sidebar'
      onClose={onClose}
      isEmpty={!track}
      emptyMessage='Select a track to view its details.'
      tabs={LIBRARY_INSPECTOR_TABS}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      tabsAriaLabel='Inspector tabs'
      objectHeader={
        track ? (
          <div className='space-y-2.5'>
            <p className='sr-only' aria-live='polite'>
              {liveAnnouncement}
            </p>
            {onBackToRelease ? (
              <DrawerBackButton
                label={track.releaseTitle}
                onClick={handleBackToRelease}
              />
            ) : null}
            <EntityHeader
              data-testid='track-entity-header'
              className='px-3 pt-3'
              title={
                editor ? (
                  <DrawerEditableTextField
                    label='Title'
                    value={track.title}
                    editable
                    density='inline'
                    displayClassName='text-sm font-semibold text-primary-token'
                    onSave={nextValue =>
                      editor.commit('title', nextValue ?? '')
                    }
                  />
                ) : (
                  track.title
                )
              }
              stableLayout
              titleLineClamp={1}
              subtitleLineClamp={1}
              reserveSubtitleSlot
              reserveMetaSlot
              reserveFooterSlot
              metaOverflow='scroll'
              subtitle={
                <span className='flex items-center gap-1.5'>
                  <span className='tabular-nums'>{trackLabel}.</span>
                  {track.releaseTitle}
                  {track.isExplicit && !editor ? (
                    <span className='rounded bg-surface-1 px-1 text-3xs font-caption text-tertiary-token'>
                      E
                    </span>
                  ) : null}
                </span>
              }
              thumbnail={
                <EntityHeaderThumbnail
                  variant='artwork'
                  src={track.releaseArtworkUrl}
                  name={`${track.releaseTitle} artwork`}
                  size={44}
                  data-testid='track-artwork'
                />
              }
              meta={
                <div className='flex items-center gap-2 text-3xs text-tertiary-token'>
                  {track.durationMs == null ? null : (
                    <span className='tabular-nums'>
                      {formatDuration(track.durationMs)}
                    </span>
                  )}
                  {track.isrc ? (
                    <span className='font-mono text-3xs tracking-wider'>
                      {track.isrc}
                    </span>
                  ) : null}
                </div>
              }
              actions={
                <DrawerHeaderActions
                  primaryActions={[]}
                  menuItems={trackActionItems}
                  onClose={onClose}
                />
              }
              footer={
                futureAccessBlocked ? (
                  <p className='text-xs text-secondary-token'>
                    {smartLinkUrl}
                    <br />
                    Your plan keeps this track closed until release day, even
                    with a key.
                  </p>
                ) : smartLinkUrl ? (
                  <ShareableLinkRow
                    url={smartLinkUrl}
                    onCopy={copyTrack}
                    density='compact'
                    surface='boxed'
                    copyButtonTitle='Copy Track Link'
                    openButtonTitle='Open Track Link'
                    onCopySuccess={() => {
                      showSmartLinkCopied();
                    }}
                    onCopyError={() => {
                      toast.error('Failed to copy link');
                    }}
                  />
                ) : null
              }
              bodyClassName='pr-9'
              footerClassName='pb-3'
            />
          </div>
        ) : undefined
      }
    >
      {activeTab === 'details' && track ? (
        <InspectorSection>
          <InspectorRow label='Track' value={trackLabel} />
          <InspectorRow
            label='Duration'
            value={
              track.durationMs == null ? '—' : formatDuration(track.durationMs)
            }
          />
          <InspectorRow label='ISRC' value={track.isrc ?? 'No ISRC'} />
          {editor ? (
            <TrackTagRows editor={editor} isExplicit={track.isExplicit} />
          ) : (
            <InspectorRow
              label='Explicit'
              value={track.isExplicit ? 'Yes' : 'No'}
            />
          )}
        </InspectorSection>
      ) : activeTab === 'assets' && track ? (
        <DrawerSurfaceCard
          variant='flat'
          className='overflow-hidden'
          testId='track-tabbed-card'
        >
          <div className='space-y-3 p-2.5'>
            <div className='flex min-h-11 items-center gap-2'>
              {playableUrl ? (
                <PlainButton
                  onClick={handleTogglePlayback}
                  aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                  aria-pressed={isPlaying}
                  className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-(--app-shell-frame-seam) bg-surface-0 text-secondary-token transition-[background-color,color,border-color] duration-subtle hover:bg-surface-1 hover:text-primary-token focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
                >
                  {isPlaying ? (
                    <Pause className='h-4 w-4' />
                  ) : (
                    <Play className='h-4 w-4 translate-x-px' />
                  )}
                </PlainButton>
              ) : (
                <span className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-(--app-shell-frame-seam) bg-surface-0 text-quaternary-token'>
                  <VolumeX className='h-4 w-4' />
                </span>
              )}

              <div className='min-w-0 flex-1 space-y-1'>
                <SeekBar
                  currentTime={currentTime}
                  duration={duration}
                  onSeek={seek}
                  disabled={!isThisTrack}
                />
                <div className='flex items-center justify-between text-3xs tabular-nums text-tertiary-token'>
                  <span>{formatDuration(Math.round(currentTime) * 1000)}</span>
                  <span>
                    {duration > 0
                      ? formatDuration(Math.round(duration) * 1000)
                      : '0:00'}
                  </span>
                </div>
              </div>
            </div>

            <div className='space-y-1 text-2xs text-tertiary-token'>
              <p>{getPreviewStatusLabel(track.previewVerification)}</p>
              {track.previewVerification === 'fallback' ? (
                <p>
                  {previewSourceLabel(track.previewSource) ?? 'Fallback source'}
                </p>
              ) : null}
              {track.previewVerification === 'unknown' ? (
                <p>Preview unavailable. Verify on streaming platforms.</p>
              ) : null}
            </div>

            <div className='text-2xs text-tertiary-token'>
              Providers: {track.providerConfidenceSummary?.canonical ?? 0}{' '}
              canonical, {track.providerConfidenceSummary?.searchFallback ?? 0}{' '}
              fallback
              {track.providerConfidenceSummary?.unknown
                ? `, ${track.providerConfidenceSummary.unknown} unknown`
                : ''}
            </div>
          </div>
        </DrawerSurfaceCard>
      ) : activeTab === 'links' && track ? (
        <div className='space-y-2'>
          <TrackPlatformLinksSection
            providers={canonicalProviders}
            missingProviders={unresolvedProviders.map(key => ({ key }))}
            findQuery={track.title}
            title='Canonical DSPs'
          />
          {fallbackProviders.length > 0 ? (
            <TrackPlatformLinksSection
              providers={fallbackProviders}
              title='Search Fallback'
              emptyMessage='No fallback DSP links available.'
            />
          ) : null}
          {unverifiedProviders.length > 0 ? (
            <TrackPlatformLinksSection
              providers={unverifiedProviders}
              title='Unverified DSPs'
              emptyMessage='No unverified DSP links available.'
            />
          ) : null}
        </div>
      ) : activeTab === 'rights' ? (
        <InspectorEmpty message='No rights findings for this track.' />
      ) : null}
    </InspectorShell>
  );
}

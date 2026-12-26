'use client';

import { Button } from '@jovie/ui';
import { ImagePlus, RefreshCw } from 'lucide-react';
import { type ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import { PRESENCE_BUTTON_DESKTOP_DENSITY } from '@/components/features/presence/PresenceStatusParts';
import {
  DrawerPropertyRow,
  DrawerSection,
  EntityHeader,
  EntityHeaderThumbnail,
  EntitySidebarShell,
} from '@/components/molecules/drawer';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import type { PresenceIdentityPhoto } from '@/lib/profile-surfaces/presence-identity';
import {
  applyPresencePhotoSync,
  derivePresencePhotoSyncPreview,
  type PresencePhotoSyncPhase,
  type PresencePhotoSyncRecord,
  readPresencePhotoSyncRecord,
  undoPresencePhotoSync,
} from '@/lib/profile-surfaces/presence-photo-sync';
import { cn } from '@/lib/utils';
import type { ProfilesWorkspaceData, ProfileWorkspaceSurfaceRow } from './data';

function PhotoCompareSlot({
  seed,
  label,
  url,
  name,
  testId,
}: Readonly<{
  seed: string;
  label: string;
  url: string | null;
  name: string;
  testId: string;
}>) {
  return (
    <div
      className='flex min-w-0 flex-1 flex-col items-center gap-2'
      data-testid={testId}
    >
      <EntityHeaderThumbnail
        variant='person'
        seed={seed}
        src={url ?? undefined}
        name={name}
        alt={`${label} photo for ${name}`}
        size={64}
      />
      <span className='text-3xs font-medium uppercase tracking-wide text-secondary-token'>
        {label}
      </span>
    </div>
  );
}

export function PresencePhotoSyncRail({
  data,
  row,
  platformPhoto,
  onClose,
  onRefreshObservation,
  refreshingObservation = false,
}: Readonly<{
  data: ProfilesWorkspaceData;
  row: ProfileWorkspaceSurfaceRow;
  platformPhoto?: PresenceIdentityPhoto | null;
  onClose: () => void;
  onRefreshObservation?: () => Promise<void> | void;
  refreshingObservation?: boolean;
}>) {
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [addedPhotoUrl, setAddedPhotoUrl] = useState<string | null>(null);
  const [observationRefreshed, setObservationRefreshed] = useState(false);
  const [phase, setPhase] = useState<PresencePhotoSyncPhase>('preview');
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<PresencePhotoSyncRecord | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setAddedPhotoUrl(null);
    setObservationRefreshed(false);
    setError(null);
    const persisted = readPresencePhotoSyncRecord({
      profileId: data.profileId,
      surfaceId: row.id,
    });
    setRecord(persisted);
    setPhase(persisted ? 'recorded' : 'preview');
  }, [data.profileId, row.id]);

  const preview = derivePresencePhotoSyncPreview({
    row,
    artistName: data.artist.name,
    artistAvatarUrl: data.artist.avatarUrl,
    platformPhoto: platformPhoto ?? row.identityPhoto,
    addedPhotoUrl,
    observationRefreshed,
  });

  const displayCurrentUrl =
    phase === 'recorded'
      ? (record?.previousPhotoUrl ?? preview.currentUrl)
      : preview.currentUrl;
  const displayProposedUrl =
    phase === 'recorded'
      ? (record?.proposedPhotoUrl ?? preview.proposedUrl)
      : preview.proposedUrl;
  const proposedLabel = phase === 'recorded' ? 'Recorded' : 'Proposed';
  const statusLabel =
    phase === 'recorded'
      ? 'Recorded · not written'
      : phase === 'applying'
        ? 'Saving…'
        : phase === 'failed'
          ? 'Failed'
          : preview.exceptionLabel;
  const statusTone =
    phase === 'recorded'
      ? 'text-success'
      : phase === 'failed' || preview.exception
        ? 'text-warning'
        : 'text-secondary-token';
  const summary =
    phase === 'recorded'
      ? 'Saved here. Destination write is unsupported, so nothing was changed on the network.'
      : phase === 'applying'
        ? 'Saving photo sync…'
        : error
          ? error
          : preview.summary;

  const handleAddPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !file.type.startsWith('image/')) {
      setError('Choose an image file to use as the canonical photo.');
      setPhase('failed');
      return;
    }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const objectUrl = URL.createObjectURL(file);
    objectUrlRef.current = objectUrl;
    setAddedPhotoUrl(objectUrl);
    setError(null);
    setPhase('preview');
  };

  const handleRefresh = async () => {
    setError(null);
    try {
      await onRefreshObservation?.();
      setObservationRefreshed(true);
      setPhase(record ? 'recorded' : 'preview');
    } catch {
      setError('Refresh failed. Try again in place.');
      setPhase('failed');
    }
  };

  const handleApply = async () => {
    if (!preview.proposedUrl || !preview.canApply) return;
    setError(null);
    setPhase('applying');
    const result = await applyPresencePhotoSync({
      profileId: data.profileId,
      surfaceId: row.id,
      platform: row.platform,
      destinationLabel: preview.destinationLabel,
      proposedPhotoUrl: preview.proposedUrl,
      previousPhotoUrl: preview.currentUrl,
    });
    if (!result.ok) {
      setError(result.error);
      setPhase('failed');
      return;
    }
    setRecord(result.record);
    setPhase('recorded');
  };

  const handleUndo = async () => {
    setError(null);
    setPhase('applying');
    const result = await undoPresencePhotoSync({
      profileId: data.profileId,
      surfaceId: row.id,
    });
    if (!result.ok) {
      setError(result.error);
      setPhase('failed');
      return;
    }
    setRecord(null);
    setPhase('preview');
  };

  const handleRetry = () => {
    setError(null);
    setPhase(record ? 'recorded' : 'preview');
    if (record) {
      void handleUndo();
      return;
    }
    void handleApply();
  };

  const isBusy = phase === 'applying';
  const footer =
    phase === 'recorded' ? (
      <Button
        type='button'
        size='sm'
        variant='secondary'
        className={cn(PRESENCE_BUTTON_DESKTOP_DENSITY, 'w-full')}
        disabled={isBusy}
        onClick={() => {
          void handleUndo();
        }}
        data-testid='presence-photo-sync-undo'
      >
        Undo
      </Button>
    ) : phase === 'failed' ? (
      <Button
        type='button'
        size='sm'
        className={cn(PRESENCE_BUTTON_DESKTOP_DENSITY, 'w-full')}
        onClick={handleRetry}
        data-testid='presence-photo-sync-retry'
      >
        Retry
      </Button>
    ) : (
      <Button
        type='button'
        size='sm'
        className={cn(PRESENCE_BUTTON_DESKTOP_DENSITY, 'w-full')}
        disabled={!preview.canApply || isBusy}
        onClick={() => {
          void handleApply();
        }}
        data-testid='presence-photo-sync-apply'
      >
        {isBusy ? 'Saving…' : 'Apply'}
      </Button>
    );

  return (
    <EntitySidebarShell
      isOpen
      ariaLabel='Fix Photo'
      onClose={onClose}
      scrollStrategy='shell'
      workspaceSurface='flat'
      entityHeaderSurface='flat'
      headerMode='minimal'
      hideMinimalHeaderBar
      footer={footer}
      footerSurface='flat'
      entityHeader={
        <EntityHeader
          className='pt-3'
          layout='grid'
          thumbnail={
            <EntityHeaderThumbnail
              variant='person'
              seed={data.profileId}
              src={displayProposedUrl ?? displayCurrentUrl ?? undefined}
              name={data.artist.name}
              alt={`Fix Photo for ${preview.destinationLabel}`}
            />
          }
          title='Fix Photo'
          subtitle={preview.destinationLabel}
          stableLayout
          titleLineClamp={1}
          subtitleLineClamp={1}
          reserveSubtitleSlot
          actions={
            <DrawerHeaderActions
              primaryActions={[]}
              overflowActions={[]}
              onClose={onClose}
            />
          }
          data-testid='presence-photo-sync-header'
        />
      }
    >
      <div
        className='space-y-3 py-3'
        data-testid='presence-photo-sync-rail'
        data-exception={preview.exception ?? 'none'}
        data-phase={phase}
        data-write-capability={preview.writeCapability}
        data-destination-write='not_attempted'
      >
        <div className='flex items-start justify-center gap-6 py-2'>
          <PhotoCompareSlot
            seed={data.profileId}
            label='Current'
            url={displayCurrentUrl}
            name={data.artist.name}
            testId='presence-photo-sync-current'
          />
          <PhotoCompareSlot
            seed={data.profileId}
            label={proposedLabel}
            url={displayProposedUrl}
            name={data.artist.name}
            testId='presence-photo-sync-proposed'
          />
        </div>

        <p
          className='text-sm text-secondary-token'
          data-testid='presence-photo-sync-summary'
        >
          {summary}
        </p>

        <DrawerSection sectionKind='details' surface='plain' className='p-0'>
          <DrawerPropertyRow
            label='Destination'
            value={preview.destinationLabel}
          />
          <DrawerPropertyRow
            label={phase === 'recorded' ? 'Status' : 'Exception'}
            value={<span className={statusTone}>{statusLabel}</span>}
          />
          <DrawerPropertyRow
            label='Network Write'
            value={
              <span className='text-secondary-token'>
                {preview.writeCapabilityLabel}
              </span>
            }
          />
        </DrawerSection>

        {preview.needsRefresh ? (
          <Button
            type='button'
            size='sm'
            variant='secondary'
            className={cn(PRESENCE_BUTTON_DESKTOP_DENSITY, 'w-full')}
            disabled={refreshingObservation || phase === 'applying'}
            onClick={() => {
              void handleRefresh();
            }}
            data-testid='presence-photo-sync-refresh'
          >
            <RefreshCw className='mr-1.5 h-3.5 w-3.5' aria-hidden />
            {refreshingObservation ? 'Refreshing…' : 'Refresh'}
          </Button>
        ) : null}

        {preview.needsAddPhoto ? (
          <>
            <input
              ref={fileInputRef}
              id={fileInputId}
              type='file'
              accept='image/*'
              hidden
              onChange={handleAddPhoto}
              data-testid='presence-photo-sync-file-input'
            />
            <Button
              type='button'
              size='sm'
              variant='secondary'
              className={cn(PRESENCE_BUTTON_DESKTOP_DENSITY, 'w-full')}
              disabled={phase === 'applying'}
              onClick={() => fileInputRef.current?.click()}
              data-testid='presence-photo-sync-add-photo'
            >
              <ImagePlus className='mr-1.5 h-3.5 w-3.5' aria-hidden />
              Add Photo
            </Button>
          </>
        ) : null}
      </div>
    </EntitySidebarShell>
  );
}

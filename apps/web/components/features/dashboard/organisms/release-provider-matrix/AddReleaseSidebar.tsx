'use client';

import { COPY_FALLBACKS } from '@/data/copyFallbacks';

// @coverage-via apps/web/tests/components/release-provider-matrix/AddReleaseSidebar.test.tsx

import {
  Button,
  Input,
  Spinner as LoadingSpinner,
  PlainButton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';
import { startOfToday } from 'date-fns';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRelease } from '@/app/app/(shell)/dashboard/releases/actions';
import { Icon } from '@/components/atoms/Icon';
import { toast } from '@/components/feedback';
import {
  DatePicker,
  parseDatePickerValue,
} from '@/components/molecules/DatePicker';
import {
  DrawerCardActionBar,
  DrawerFormField,
  DrawerSettingsToggle,
  DrawerSurfaceCard,
  EntityHeader,
  EntitySidebarShell,
} from '@/components/molecules/drawer';
import { GenrePicker } from '@/components/molecules/GenrePicker';
import { AvatarUploadable } from '@/components/organisms/AvatarUploadable';
import { ReleaseFields } from '@/components/organisms/release-sidebar/ReleaseFields';
import type { ReleaseViewModel } from '@/lib/discography/types';

const RELEASE_TYPE_OPTIONS = [
  { value: 'single', label: 'Single' },
  { value: 'ep', label: 'EP' },
  { value: 'album', label: 'Album' },
  { value: 'compilation', label: 'Compilation' },
  { value: 'live', label: 'Live' },
] as const;

type ReleaseType = (typeof RELEASE_TYPE_OPTIONS)[number]['value'];

function parseDateValue(value: string): Date | undefined {
  return parseDatePickerValue(value);
}

export interface AddReleaseSidebarProps {
  readonly isOpen: boolean;
  readonly artistName?: string | null;
  readonly onClose: () => void;
  readonly onCreated: (release: ReleaseViewModel) => void;
  readonly onArtworkUploaded?: (releaseId: string, artworkUrl: string) => void;
}

export function AddReleaseSidebar(props: AddReleaseSidebarProps) {
  // Closing the drawer starts a fresh form session: the keyed child remounts
  // with empty state, so no effect has to reset fields on the open flag.
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.isOpen);
  if (props.isOpen !== wasOpen) {
    setWasOpen(props.isOpen);
    if (!props.isOpen) setSession(current => current + 1);
  }

  return <AddReleaseSidebarForm key={session} {...props} />;
}

function AddReleaseSidebarForm({
  isOpen,
  artistName,
  onClose,
  onCreated,
  onArtworkUploaded,
}: AddReleaseSidebarProps) {
  const [title, setTitle] = useState('');
  const [releaseType, setReleaseType] = useState<ReleaseType>('single');
  const [releaseDate, setReleaseDate] = useState('');
  const [revealDate, setRevealDate] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [isExplicit, setIsExplicit] = useState(false);
  const [stagedArtworkFile, setStagedArtworkFile] = useState<File | null>(null);
  const [stagedArtworkPreviewUrl, setStagedArtworkPreviewUrl] = useState<
    string | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const releaseTypeLabel =
    RELEASE_TYPE_OPTIONS.find(option => option.value === releaseType)?.label ??
    'Single';

  // Show reveal date field when release date is in the future
  const isFutureRelease = useMemo(() => {
    const parsedReleaseDate = parseDateValue(releaseDate);
    return parsedReleaseDate ? parsedReleaseDate > startOfToday() : false;
  }, [releaseDate]);

  const replaceStagedArtworkPreview = useCallback((nextUrl: string | null) => {
    setStagedArtworkPreviewUrl(nextUrl);
  }, []);

  const resetForm = useCallback(() => {
    setTitle('');
    setReleaseType('single');
    setReleaseDate('');
    setRevealDate('');
    setGenres([]);
    setIsExplicit(false);
    setStagedArtworkFile(null);
    replaceStagedArtworkPreview(null);
  }, [replaceStagedArtworkPreview]);

  // Focus the title when the drawer opens (the field is mounted while closed).
  const titleInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isOpen) titleInputRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (stagedArtworkPreviewUrl) {
        URL.revokeObjectURL(stagedArtworkPreviewUrl);
      }
    };
  }, [stagedArtworkPreviewUrl]);

  const handleArtworkStage = useCallback(
    async (file: File) => {
      const previewUrl = URL.createObjectURL(file);
      setStagedArtworkFile(file);
      replaceStagedArtworkPreview(previewUrl);
      return previewUrl;
    },
    [replaceStagedArtworkPreview]
  );

  const handleSubmit = useCallback(async () => {
    if (!title.trim()) {
      toast.error('Title is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createRelease({
        title: title.trim(),
        releaseType,
        releaseDate: releaseDate || null,
        revealDate: revealDate || null,
        ...(releaseDate && {
          releaseTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
        genres,
        isExplicit,
      });

      if (!result.success) {
        toast.error(result.message);
        return;
      }

      if (!result.release || !result.releaseId) {
        toast.error('Release created, but the editor could not be opened.');
        return;
      }

      const releaseId = result.releaseId;
      const artworkFile = stagedArtworkFile;
      const createdRelease = result.release;

      toast.success(result.message);
      resetForm();
      onCreated(createdRelease);
      onClose();

      if (artworkFile) {
        void (async () => {
          const formData = new FormData();
          formData.append('file', artworkFile);

          try {
            const response = await fetch(
              `/api/images/artwork/upload?releaseId=${encodeURIComponent(releaseId)}`,
              {
                method: 'POST',
                body: formData,
              }
            );

            if (!response.ok) {
              const error = await response
                .json()
                .catch(() => ({ message: 'Upload failed' }));
              throw new Error(error.message ?? 'Failed to upload artwork');
            }

            const uploadResult = (await response.json()) as {
              artworkUrl?: string;
            };

            if (uploadResult.artworkUrl) {
              onArtworkUploaded?.(createdRelease.id, uploadResult.artworkUrl);
            }
          } catch {
            toast.warning(
              'Release created, but artwork upload failed. You can retry from the release drawer.'
            );
          }
        })();
      }
    } catch {
      toast.error('Failed to create release. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }, [
    genres,
    isExplicit,
    onClose,
    onCreated,
    onArtworkUploaded,
    releaseDate,
    revealDate,
    releaseType,
    resetForm,
    stagedArtworkFile,
    title,
  ]);

  const handleClose = useCallback(() => {
    if (isSubmitting) {
      return;
    }

    resetForm();
    onClose();
  }, [isSubmitting, onClose, resetForm]);

  return (
    <EntitySidebarShell
      isOpen={isOpen}
      ariaLabel='Add release'
      data-testid='add-release-sidebar'
      scrollStrategy='shell'
      onClose={handleClose}
      headerMode='minimal'
      hideMinimalHeaderBar
      footerSurface='flat'
      footer={
        <Button
          variant='primary'
          size='sm'
          className='w-full'
          onClick={handleSubmit}
          disabled={isSubmitting || !title.trim()}
        >
          {isSubmitting ? (
            <>
              <LoadingSpinner size='sm' className='mr-2' />
              Creating...
            </>
          ) : (
            'Create Release'
          )}
        </Button>
      }
      entityHeader={
        <DrawerSurfaceCard
          variant='flat'
          className='overflow-hidden'
          testId='add-release-header-card'
        >
          <div className='py-3'>
            <EntityHeader
              eyebrow='Release preview'
              stableLayout
              titleLineClamp={1}
              subtitleLineClamp={1}
              reserveSubtitleSlot
              reserveMetaSlot
              metaOverflow='scroll'
              thumbnail={
                <AvatarUploadable
                  src={stagedArtworkPreviewUrl}
                  alt={title ? `${title} artwork` : 'New release artwork'}
                  name={title || COPY_FALLBACKS.release}
                  size='2xl'
                  shape='artwork'
                  uploadable
                  onUpload={handleArtworkStage}
                  showHoverOverlay
                />
              }
              title={title || COPY_FALLBACKS.release}
              subtitle={
                artistName ? <span>{artistName}</span> : 'No artist selected'
              }
              actions={
                <DrawerCardActionBar
                  primaryActions={[]}
                  onClose={handleClose}
                  overflowTriggerPlacement='card-top-right'
                  overflowTriggerIcon='vertical'
                  className='border-0 bg-transparent px-0 py-0'
                />
              }
              meta={
                <ReleaseFields
                  releaseDate={releaseDate || undefined}
                  releaseType={releaseType}
                  totalTracks={releaseType === 'single' ? 1 : undefined}
                />
              }
              className='min-w-0 flex-1'
              bodyClassName='pr-9'
              data-testid='entity-header-card'
            />
          </div>
        </DrawerSurfaceCard>
      }
    >
      <DrawerSurfaceCard variant='flat' className='overflow-hidden'>
        <div
          className='space-y-3.5 py-3'
          data-testid='add-release-details-card'
        >
          <p className='text-2xs font-semibold leading-none tracking-tight text-tertiary-token'>
            Details
          </p>

          <DrawerFormField label='Title' htmlFor='release-title'>
            <Input
              id='release-title'
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder='My New Release' // ui-casing-allow: default release title placeholder
              ref={titleInputRef}
            />
          </DrawerFormField>

          <DrawerFormField label='Release Type' htmlFor='release-type'>
            <Select
              value={releaseType}
              onValueChange={value => setReleaseType(value as ReleaseType)}
            >
              <SelectTrigger id='release-type'>
                <SelectValue>{releaseTypeLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {RELEASE_TYPE_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DrawerFormField>

          <DrawerFormField label='Release Date' htmlFor='release-date'>
            <DatePicker
              id='release-date'
              value={releaseDate}
              onChange={setReleaseDate}
              disablePortal
            />
          </DrawerFormField>

          {isFutureRelease && (
            <DrawerFormField label='Reveal Date' htmlFor='reveal-date'>
              <DatePicker
                id='reveal-date'
                value={revealDate}
                onChange={setRevealDate}
              />
              <p className='mt-1 text-2xs text-tertiary-token'>
                Leave blank to keep this off the public profile until release
                day.
              </p>
            </DrawerFormField>
          )}

          <DrawerFormField label='Genres'>
            <GenrePicker
              selected={genres}
              onChange={setGenres}
              trigger={
                <PlainButton className='flex min-h-8 w-full items-center justify-between gap-2 rounded-lg bg-surface-1 px-3 py-1.5 text-left text-xs text-primary-token transition-colors duration-subtle hover:bg-surface-2'>
                  <span className='flex min-w-0 flex-1 flex-wrap gap-1.5'>
                    {genres.length > 0 ? (
                      genres.map(genre => (
                        <span
                          key={genre}
                          className='rounded-full bg-surface-1 px-2 py-0.5 text-2xs capitalize text-secondary-token'
                        >
                          {genre}
                        </span>
                      ))
                    ) : (
                      <span className='text-tertiary-token'>Add genres...</span>
                    )}
                  </span>
                  <Icon
                    name='ChevronDown'
                    className='h-3.5 w-3.5 shrink-0 text-tertiary-token'
                    aria-hidden='true'
                  />
                </PlainButton>
              }
            />
          </DrawerFormField>

          <DrawerSettingsToggle
            label='Explicit'
            checked={isExplicit}
            onCheckedChange={setIsExplicit}
            ariaLabel='Mark release as explicit'
          />
        </div>
      </DrawerSurfaceCard>
    </EntitySidebarShell>
  );
}

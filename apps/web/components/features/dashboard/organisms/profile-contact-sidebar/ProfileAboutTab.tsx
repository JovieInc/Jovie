'use client';

import {
  Badge,
  Button,
  CompositeField,
  HostDrawnInput,
  HostDrawnTextarea,
  PlainButton,
} from '@jovie/ui';
import {
  Calendar,
  Check,
  Home,
  ImagePlus,
  LoaderCircle,
  type LucideIcon,
  MapPin,
  Plus,
  X,
} from 'lucide-react';
import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAvatarUpload } from '@/components/hooks/useAvatarUpload';
import {
  DrawerAsyncToggle,
  DrawerSection,
  DrawerSectionHeading,
} from '@/components/molecules/drawer';
import { GenrePicker } from '@/components/molecules/GenrePicker';
import { LocationPicker } from '@/components/molecules/LocationPicker';
import { LINEAR_SURFACE } from '@/components/tokens/linear-surface';
import { cn } from '@/lib/utils';
import type { PressPhoto } from '@/types/press-photos';
import './ProfileAboutTab.surface.css';

const MAX_PRESS_PHOTOS = 6;

function DetailLabel({ children }: { readonly children: string }) {
  return (
    <span className='text-2xs font-medium text-tertiary-token'>{children}</span>
  );
}

interface ProfileAboutTabProps {
  readonly bio: string | null;
  /** What the page shows while the bio is empty, built from the songs. */
  readonly songBio?: string | null;
  readonly genres: string[] | null;
  readonly location: string | null;
  readonly hometown: string | null;
  readonly activeSinceYear: number | null;
  readonly allowPhotoDownloads: boolean;
  readonly showOldReleases: boolean;
  /** Only the owning profile surface supplies its authorized settings actions. */
  readonly settingsActions?: {
    readonly onAllowPhotoDownloadsChange: (value: boolean) => Promise<void>;
    readonly onShowOldReleasesChange: (value: boolean) => Promise<void>;
  };
  readonly pressPhotos?: readonly PressPhoto[];
  readonly onBioChange?: (bio: string) => void;
  readonly onLocationChange?: (location: string | null) => void;
  readonly onHometownChange?: (hometown: string | null) => void;
  readonly onGenresChange?: (genres: string[]) => void;
  readonly onPressPhotoUpload?: (file: File) => Promise<PressPhoto>;
  readonly onPressPhotoDelete?: (photoId: string) => Promise<void>;
  readonly onPressPhotoApprove?: (photoId: string) => Promise<void>;
}

/** Inline-editable textarea for bio (click-to-edit pattern). */
function EditableBio({
  value,
  suggestion = null,
  onChange,
}: {
  readonly value: string | null;
  /** Shown and used as the starting text while there is no saved bio. */
  readonly suggestion?: string | null;
  readonly onChange: (bio: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const shown = value?.trim() ? value : suggestion;
  const [draft, setDraft] = useState(shown ?? '');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && textareaRef.current) {
      const len = textareaRef.current.value.length;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [editing]);

  const handleSave = useCallback(() => {
    setEditing(false);
    const trimmed = draft.trim();
    // Leaving our sentence as it is saves nothing, so it keeps up with new songs.
    if (trimmed !== (shown ?? '').trim()) {
      onChange(trimmed);
    }
  }, [draft, shown, onChange]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraft(shown ?? '');
        setEditing(false);
      }
    },
    [shown]
  );

  if (!editing) {
    return (
      <Button
        variant='ghost'
        size='sm'
        type='button'
        aria-label={shown ? `Edit Bio: ${shown}` : 'Click to add a bio...'}
        onClick={() => {
          setDraft(shown ?? '');
          setEditing(true);
        }}
        className='w-full cursor-text rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-surface-0'
      >
        {shown ? (
          <p className='text-app leading-relaxed text-secondary-token whitespace-pre-wrap'>
            {shown}
          </p>
        ) : (
          <p className='text-app text-tertiary-token'>Click to add a bio...</p>
        )}
      </Button>
    );
  }

  return (
    <div className='profile-about-bio-field'>
      {/* CompositeField draws the frame and its radius-following focus ring. */}
      <CompositeField shape='md' surface='shell'>
        <HostDrawnTextarea
          ref={textareaRef}
          aria-label='Bio'
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={handleSave}
          onKeyDown={handleKeyDown}
          maxLength={512}
          rows={4}
          className='w-full resize-none'
          placeholder='Write your bio…'
        />
      </CompositeField>
    </div>
  );
}

/** Renders a location-style field: editable via LocationPicker or static text. */
function LocationField({
  icon: Icon,
  value,
  label,
  addLabel,
  onChange,
}: {
  readonly icon: LucideIcon;
  readonly value: string | null;
  readonly label: (v: string) => string;
  readonly addLabel: string;
  readonly onChange?: (v: string | null) => void;
}) {
  if (value) {
    if (onChange) {
      return (
        <LocationPicker
          value={value}
          onSelect={onChange}
          placeholder={`Change ${addLabel.toLowerCase()}`}
          trigger={
            <Button
              variant='ghost'
              size='sm'
              type='button'
              className='flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs text-secondary-token transition-colors hover:bg-surface-0 hover:text-primary-token'
            >
              <Icon
                className='h-3.5 w-3.5 shrink-0 text-tertiary-token'
                aria-hidden='true'
              />
              <span className='capitalize'>{label(value)}</span>
            </Button>
          }
        />
      );
    }
    return (
      <div className='flex items-center gap-2 text-xs text-tertiary-token'>
        <Icon className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
        <span className='capitalize'>{label(value)}</span>
      </div>
    );
  }

  if (onChange) {
    return (
      <LocationPicker
        value={null}
        onSelect={onChange}
        placeholder={`Add your ${addLabel.toLowerCase()}`}
        trigger={
          <Button
            variant='ghost'
            size='sm'
            type='button'
            className='flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs text-tertiary-token transition-colors hover:bg-surface-0 hover:text-secondary-token'
          >
            <Icon className='h-3.5 w-3.5 shrink-0' aria-hidden='true' />
            <span>Add your {addLabel.toLowerCase()}</span>
          </Button>
        }
      />
    );
  }

  return null;
}

function PressPhotoPreview({
  photo,
  statusLabel,
  onDelete,
  onApprove,
  deleting = false,
  approving = false,
}: {
  readonly photo: PressPhoto;
  readonly statusLabel?: string;
  readonly onDelete?: (photoId: string) => Promise<void>;
  readonly onApprove?: (photoId: string) => Promise<void>;
  readonly deleting?: boolean;
  readonly approving?: boolean;
}) {
  const busy = deleting || approving;
  return (
    <figure className='min-w-0 space-y-1.5'>
      <div className='relative aspect-[4/5] overflow-hidden rounded-xl bg-surface-0'>
        <Image
          src={photo.smallUrl ?? photo.mediumUrl ?? photo.blobUrl ?? ''}
          alt={photo.originalFilename ?? 'Press photo'}
          fill
          sizes='(max-width: 768px) 45vw, 160px'
          className='object-cover'
        />
      </div>
      {statusLabel || photo.sourcePlatform || onApprove || onDelete ? (
        <figcaption className='space-y-1.5'>
          {photo.sourcePlatform ? (
            <p className='text-3xs capitalize text-secondary-token'>
              {photo.sourcePlatform.replace('_', ' ')}
            </p>
          ) : null}
          {statusLabel ? (
            <p className='text-3xs text-secondary-token'>{statusLabel}</p>
          ) : null}
          {onApprove || onDelete ? (
            <div className='flex items-center justify-end gap-1.5'>
              {onApprove ? (
                <Button
                  variant='secondary'
                  size='sm'
                  type='button'
                  onClick={() => onApprove(photo.id)}
                  disabled={busy}
                  className='min-w-0 flex-1'
                  aria-label='Approve Press Photo For Public Profile'
                >
                  {approving ? (
                    <LoaderCircle className='h-3 w-3 animate-spin' />
                  ) : (
                    <Check className='h-3 w-3' />
                  )}
                  Approve
                </Button>
              ) : null}
              {onDelete ? (
                <Button
                  variant='ghost'
                  size='icon-sm'
                  type='button'
                  onClick={() => onDelete(photo.id)}
                  disabled={busy}
                  aria-label={
                    photo.status === 'ready'
                      ? 'Delete Press Photo'
                      : 'Delete Imported Photo'
                  }
                >
                  {deleting ? (
                    <LoaderCircle className='h-3.5 w-3.5 animate-spin' />
                  ) : (
                    <X className='h-3.5 w-3.5' />
                  )}
                </Button>
              ) : null}
            </div>
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

function PressPhotosSection({
  pressPhotos,
  onUpload,
  onDelete,
  onApprove,
}: {
  readonly pressPhotos: readonly PressPhoto[];
  readonly onUpload?: (file: File) => Promise<PressPhoto>;
  readonly onDelete?: (photoId: string) => Promise<void>;
  readonly onApprove?: (photoId: string) => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);
  const [approvingPhotoId, setApprovingPhotoId] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const { handleFileUpload, isUploading, previewUrl, uploadProgress } =
    useAvatarUpload({
      onUpload: async file => {
        if (!onUpload) {
          return '';
        }

        const uploaded = await onUpload(file);
        return uploaded.smallUrl ?? uploaded.blobUrl ?? '';
      },
      onError: message => setUploadError(message),
      onSuccess: () => setUploadError(null),
      analyticsPrefix: 'press_photo',
    });

  const canUpload = Boolean(onUpload) && pressPhotos.length < MAX_PRESS_PHOTOS;

  // Split photos into drafts and published
  const draftPhotos = pressPhotos.filter(p => p.status === 'draft');
  const publishedPhotos = pressPhotos.filter(p => p.status === 'ready');
  const otherStatusPhotos = pressPhotos.filter(
    p => p.status !== 'draft' && p.status !== 'ready'
  );

  const handleSelectFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) {
        return;
      }

      setUploadError(null);
      await handleFileUpload(file);
      event.target.value = '';
    },
    [handleFileUpload]
  );

  const handleDelete = useCallback(
    async (photoId: string) => {
      if (!onDelete) {
        return;
      }

      setDeletingPhotoId(photoId);
      try {
        await onDelete(photoId);
      } finally {
        setDeletingPhotoId(current => (current === photoId ? null : current));
      }
    },
    [onDelete]
  );

  const handleApprove = useCallback(
    async (photoId: string) => {
      if (!onApprove) {
        return;
      }

      setApprovingPhotoId(photoId);
      try {
        await onApprove(photoId);
      } finally {
        setApprovingPhotoId(current => (current === photoId ? null : current));
      }
    },
    [onApprove]
  );

  const handleApproveAll = useCallback(async () => {
    if (!onApprove) return;
    setUploadError(null);
    let failedCount = 0;

    for (const photo of draftPhotos) {
      try {
        await handleApprove(photo.id);
      } catch {
        failedCount += 1;
      }
    }

    if (failedCount > 0) {
      setUploadError(
        `Failed to approve ${failedCount} photo${failedCount > 1 ? 's' : ''}. Please try again.`
      );
    }
  }, [onApprove, draftPhotos, handleApprove]);

  const remainingSlots = MAX_PRESS_PHOTOS - pressPhotos.length;

  return (
    <DrawerSection className={cn(LINEAR_SURFACE.drawerCard, 'space-y-3 p-3')}>
      <div className='flex items-center justify-between gap-3'>
        <DrawerSectionHeading>Press Photos</DrawerSectionHeading>
        <div className='flex items-center gap-1.5'>
          {draftPhotos.length > 0 && (
            <Badge variant='outline' className='text-3xs tabular-nums'>
              {draftPhotos.length} Unpublished
            </Badge>
          )}
          <Badge variant='secondary' className='text-3xs tabular-nums'>
            {pressPhotos.length}/{MAX_PRESS_PHOTOS}
          </Badge>
        </div>
      </div>

      {/* First-import banner */}
      {draftPhotos.length > 0 && onApprove && !bannerDismissed && (
        <div className='relative rounded-lg border border-(--app-shell-frame-seam) bg-surface-1 px-3 py-2'>
          <Button
            variant='ghost'
            size='icon'
            type='button'
            onClick={() => setBannerDismissed(true)}
            className='absolute top-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-tertiary-token hover:text-default'
            aria-label='Dismiss'
          >
            <X className='h-3 w-3' />
          </Button>
          <p className='pr-5 text-2xs text-secondary-token'>
            We found {draftPhotos.length} photo
            {draftPhotos.length > 1 ? 's' : ''} from your streaming profiles.
            Approve the ones you want on your public profile.
          </p>
          {draftPhotos.length >= 2 && (
            <Button
              variant='link'
              size='sm'
              type='button'
              onClick={handleApproveAll}
              className='mt-1.5 text-2xs font-medium text-accent hover:underline'
            >
              Approve All
            </Button>
          )}
        </div>
      )}

      {draftPhotos.length > 0 && (
        <div className='space-y-1.5'>
          <p className='text-3xs font-medium text-tertiary-token'>
            Unpublished
          </p>
          <div className='grid grid-cols-2 gap-2'>
            {draftPhotos.map(photo => (
              <PressPhotoPreview
                key={photo.id}
                photo={photo}
                statusLabel='Hidden from public profile'
                onDelete={onDelete ? handleDelete : undefined}
                onApprove={onApprove ? handleApprove : undefined}
                deleting={deletingPhotoId === photo.id}
                approving={approvingPhotoId === photo.id}
              />
            ))}
          </div>
        </div>
      )}

      {otherStatusPhotos.length > 0 && (
        <div className='space-y-1.5'>
          <p className='text-3xs font-medium text-tertiary-token'>
            Other status
          </p>
          <div className='grid grid-cols-2 gap-2'>
            {otherStatusPhotos.map(photo => (
              <PressPhotoPreview
                key={photo.id}
                photo={photo}
                statusLabel={photo.status}
                onDelete={onDelete ? handleDelete : undefined}
                deleting={deletingPhotoId === photo.id}
              />
            ))}
          </div>
        </div>
      )}

      {(publishedPhotos.length > 0 || canUpload) && (
        <div className='space-y-1.5'>
          {draftPhotos.length > 0 && publishedPhotos.length > 0 && (
            <p className='text-3xs font-medium text-tertiary-token'>
              Published
            </p>
          )}
          <div className='grid grid-cols-2 gap-2'>
            {publishedPhotos.map(photo => (
              <PressPhotoPreview
                key={photo.id}
                photo={photo}
                onDelete={onDelete ? handleDelete : undefined}
                deleting={deletingPhotoId === photo.id}
              />
            ))}
          </div>
          <PlainButton
            type='button'
            onClick={() => fileInputRef.current?.click()}
            disabled={!canUpload || isUploading}
            data-uploading={isUploading ? '' : undefined}
            className='profile-about-add-photo relative flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-(--app-shell-frame-seam) bg-surface-0 px-3 text-center'
          >
            {isUploading && previewUrl ? (
              <Image
                src={previewUrl}
                alt='Press photo preview'
                fill
                sizes='(max-width: 768px) 45vw, 160px'
                className='object-cover'
              />
            ) : (
              <>
                <div className='inline-flex h-9 w-9 items-center justify-center rounded-full border border-(--app-shell-frame-seam) bg-surface-1 text-secondary-token'>
                  <ImagePlus className='h-4 w-4' />
                </div>
                <div className='space-y-0.5'>
                  <p className='text-xs font-medium text-secondary-token'>
                    Add photo
                  </p>
                  <p className='text-2xs text-tertiary-token'>
                    AVIF, JPG, PNG, HEIC
                  </p>
                </div>
              </>
            )}
          </PlainButton>
          <p
            aria-live='polite'
            className='min-h-4 text-2xs tabular-nums text-secondary-token'
          >
            {isUploading ? `Uploading ${uploadProgress}%` : null}
          </p>
        </div>
      )}

      {!canUpload &&
        pressPhotos.length >= MAX_PRESS_PHOTOS &&
        remainingSlots === 0 && (
          <p className='text-2xs text-tertiary-token'>
            Remove a photo to upload another.
          </p>
        )}
      {!canUpload &&
        pressPhotos.length >= MAX_PRESS_PHOTOS &&
        remainingSlots > 0 && (
          <p className='text-2xs text-tertiary-token'>
            {remainingSlots} upload {remainingSlots === 1 ? 'slot' : 'slots'}{' '}
            remaining.
          </p>
        )}

      {uploadError && <p className='text-2xs text-error'>{uploadError}</p>}

      <HostDrawnInput
        ref={fileInputRef}
        type='file'
        accept='image/*,.heic,.heif'
        visuallyHidden
        tabIndex={-1}
        aria-label='Choose Press Photo File'
        onChange={event => {
          handleSelectFile(event);
        }}
      />
    </DrawerSection>
  );
}

export function ProfileAboutTab({
  bio,
  songBio = null,
  genres,
  location,
  hometown,
  activeSinceYear,
  allowPhotoDownloads,
  showOldReleases,
  settingsActions,
  pressPhotos = [],
  onBioChange,
  onLocationChange,
  onHometownChange,
  onGenresChange,
  onPressPhotoUpload,
  onPressPhotoDelete,
  onPressPhotoApprove,
}: ProfileAboutTabProps) {
  const hasGenres = genres && genres.length > 0;
  const hasMetadata =
    Boolean(location) || Boolean(hometown) || Boolean(activeSinceYear);
  const editable = Boolean(onLocationChange);

  return (
    <div className='space-y-4'>
      <div className={cn(LINEAR_SURFACE.drawerCard, 'space-y-3 p-3')}>
        <div className='space-y-1.5'>
          <DetailLabel>Bio</DetailLabel>
          {onBioChange && (
            <EditableBio
              value={bio}
              suggestion={songBio}
              onChange={onBioChange}
            />
          )}
          {onBioChange && !bio?.trim() && songBio && (
            <p className='px-1 text-2xs text-tertiary-token'>
              Jovie wrote this from your songs. Tap it to edit.
            </p>
          )}
          {!onBioChange && bio && (
            <p className='whitespace-pre-wrap text-xs leading-relaxed text-secondary-token'>
              {bio}
            </p>
          )}
          {!onBioChange && !bio && (
            <p className='text-xs text-tertiary-token'>
              No bio yet. Use the chat to generate one.
            </p>
          )}
        </div>

        {(hasMetadata || editable) && (
          <div className='space-y-2'>
            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-4 sm:gap-y-2'>
              <div className='space-y-1'>
                <DetailLabel>Location</DetailLabel>
                <LocationField
                  icon={MapPin}
                  value={location}
                  label={v => v}
                  addLabel='Location'
                  onChange={onLocationChange}
                />
              </div>
              <div className='space-y-1'>
                <DetailLabel>Hometown</DetailLabel>
                <LocationField
                  icon={Home}
                  value={hometown}
                  label={v => v}
                  addLabel='Hometown'
                  onChange={onHometownChange}
                />
              </div>
            </div>

            {Boolean(activeSinceYear) && (
              <div className='space-y-1' data-testid='active-since'>
                <DetailLabel>Active Since</DetailLabel>
                <div className='flex items-center gap-2 text-xs text-secondary-token'>
                  <Calendar
                    className='h-3.5 w-3.5 shrink-0 text-tertiary-token'
                    aria-hidden='true'
                  />
                  <span>{activeSinceYear}</span>
                </div>
              </div>
            )}
          </div>
        )}

        <div className='space-y-1.5'>
          <DetailLabel>Genres</DetailLabel>
          {hasGenres && (
            <div className='flex flex-wrap gap-1.5'>
              {genres.map(genre => (
                <Badge
                  key={genre}
                  variant='secondary'
                  className='gap-1 capitalize'
                >
                  {genre}
                  {onGenresChange && (
                    <Button
                      variant='ghost'
                      size='icon'
                      type='button'
                      onClick={() =>
                        onGenresChange(genres.filter(g => g !== genre))
                      }
                      className='ml-0.5 h-auto w-auto p-0 hover:text-primary-token transition-colors'
                      aria-label={`Remove ${genre}`}
                    >
                      <X className='h-3 w-3' />
                    </Button>
                  )}
                </Badge>
              ))}
              {onGenresChange && (
                <GenrePicker
                  selected={genres}
                  onChange={onGenresChange}
                  trigger={
                    <Button
                      variant='ghost'
                      size='sm'
                      type='button'
                      className='inline-flex items-center gap-0.5 rounded-full border border-dashed border-subtle px-2.5 py-0.5 text-2xs font-medium text-tertiary-token transition-colors hover:border-secondary-token hover:text-secondary-token'
                    >
                      <Plus className='h-3 w-3' />
                      Add
                    </Button>
                  }
                />
              )}
            </div>
          )}
          {!hasGenres && onGenresChange && (
            <GenrePicker
              selected={[]}
              onChange={onGenresChange}
              trigger={
                <Button
                  variant='ghost'
                  size='sm'
                  type='button'
                  className='flex items-center gap-1.5 text-xs text-tertiary-token transition-colors hover:text-secondary-token'
                >
                  <Plus className='h-3.5 w-3.5' />
                  <span>Add genres</span>
                </Button>
              }
            />
          )}
          {!hasGenres && !onGenresChange && (
            <p className='text-xs text-tertiary-token'>
              Auto-detected from your music connections.
            </p>
          )}
        </div>
      </div>

      {(pressPhotos.length > 0 || onPressPhotoUpload || onPressPhotoDelete) && (
        <PressPhotosSection
          pressPhotos={pressPhotos}
          onUpload={onPressPhotoUpload}
          onDelete={onPressPhotoDelete}
          onApprove={onPressPhotoApprove}
        />
      )}

      {settingsActions ? (
        <DrawerSection
          title='Settings'
          collapsible={false}
          className={cn(LINEAR_SURFACE.drawerCard, 'space-y-2 p-3')}
        >
          <DrawerAsyncToggle
            label='Photo Downloads'
            ariaLabel='Allow profile photo downloads on public pages'
            checked={allowPhotoDownloads}
            onToggle={settingsActions.onAllowPhotoDownloadsChange}
            successMessage={on =>
              on
                ? 'Photo Downloads enabled for visitors'
                : 'Photo Downloads disabled'
            }
          />
          <DrawerAsyncToggle
            label='Show Releases Older Than 90 Days'
            ariaLabel='Keep showing releases older than 90 days on your public profile'
            checked={showOldReleases}
            onToggle={settingsActions.onShowOldReleasesChange}
            testId='profile-contact-lower-settings-control'
            successMessage={on =>
              on
                ? 'Old releases will stay visible on your profile'
                : 'Releases older than 90 days will be hidden'
            }
          />
        </DrawerSection>
      ) : null}
    </div>
  );
}

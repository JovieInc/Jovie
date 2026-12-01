'use client';

import { Button, HostDrawnInput, Input } from '@jovie/ui';
import { AlertCircle } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useRef } from 'react';
import { toast } from '@/components/feedback';
import { useAvatarUpload } from '@/components/hooks/useAvatarUpload';
import {
  DrawerEditableTextField,
  DrawerPropertyRow,
  DrawerSection,
} from '@/components/molecules/drawer';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { AvatarUploadable } from '@/components/organisms/AvatarUploadable';
import { BASE_URL } from '@/constants/app';
import { SettingsStatusPill } from '@/features/dashboard/molecules/SettingsStatusPill';
import {
  AVATAR_MAX_FILE_SIZE_BYTES,
  SUPPORTED_IMAGE_MIME_TYPES,
} from '@/lib/images/config';
import type { ProfileFormData, SettingsProfileSectionProps } from './types';
import { useSettingsProfile } from './useSettingsProfile';

const PROFILE_INPUT_CLASS =
  'block w-full rounded-lg border border-subtle bg-surface-0 px-3 py-2 text-app text-primary-token placeholder:text-tertiary-token transition-[background-color,border-color,box-shadow] duration-subtle focus-visible:border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/20';
const PROFILE_LABEL_COLUMN_WIDTH = '168px';
const PROFILE_ROW_CLASS =
  'grid gap-2 py-3 sm:grid-cols-[var(--profile-label-column-width)_minmax(0,1fr)] sm:items-start sm:gap-x-5';
const PROFILE_FIELD_COLUMN_CLASS = 'w-full sm:max-w-105';
const PROFILE_LAYOUT_VARS = {
  '--profile-label-column-width': PROFILE_LABEL_COLUMN_WIDTH,
} as CSSProperties;

const DRAWER_PROFILE_FIELDS: readonly {
  readonly field: keyof Pick<
    ProfileFormData,
    'displayName' | 'username' | 'bio' | 'location' | 'hometown'
  >;
  readonly label: string;
  readonly emptyLabel: string;
  readonly multiline?: boolean;
  readonly maxLength?: number;
}[] = [
  { field: 'displayName', label: 'Display Name', emptyLabel: 'Add name' },
  { field: 'username', label: 'Username', emptyLabel: 'Add username' },
  {
    field: 'bio',
    label: 'Bio',
    emptyLabel: 'Add bio',
    multiline: true,
    maxLength: 512,
  },
  { field: 'location', label: 'Current Location', emptyLabel: 'Add location' },
  { field: 'hometown', label: 'Hometown', emptyLabel: 'Add hometown' },
];

export function SettingsProfileSection({
  artist,
  avatarQuality,
  presentation = 'page',
  onArtistUpdate,
  onRefresh,
}: SettingsProfileSectionProps) {
  const profileDomain = BASE_URL.replace(/^https?:\/\//, '');
  const inDrawer = presentation === 'drawer';

  const {
    formData,
    setFormData,
    profileSaveStatus,
    setProfileSaveStatus,
    handleAvatarUpload,
    handleAvatarUpdate,
    saveProfile,
    flushSave,
  } = useSettingsProfile({
    artist,
    onArtistUpdate,
    onRefresh,
  });
  const shouldPersistProfileRef = useRef(false);

  const handleFieldChange = (
    field:
      | 'username'
      | 'displayName'
      | 'bio'
      | 'location'
      | 'hometown'
      | 'careerHighlights'
      | 'targetPlaylists',
    value: string
  ) => {
    shouldPersistProfileRef.current = true;
    setFormData(previous => ({ ...previous, [field]: value }));
  };

  useEffect(() => {
    if (!shouldPersistProfileRef.current) {
      return;
    }

    shouldPersistProfileRef.current = false;
    setProfileSaveStatus(state => ({ ...state, success: null, error: null }));
    saveProfile({
      displayName: formData.displayName,
      username: formData.username,
      ...(inDrawer ? { bio: formData.bio } : {}),
      location: formData.location,
      hometown: formData.hometown,
      careerHighlights: formData.careerHighlights,
      targetPlaylists: formData.targetPlaylists,
    });
    if (inDrawer) {
      // Inline edits commit once; enqueue the new form before flushing it.
      flushSave();
    }
  }, [formData, inDrawer, saveProfile, flushSave, setProfileSaveStatus]);

  if (inDrawer) {
    return (
      <DrawerSection
        title='Profile Details'
        sectionKind='facts'
        collapsible={false}
      >
        <div className='space-y-2'>
          {DRAWER_PROFILE_FIELDS.map(field => (
            <DrawerPropertyRow
              key={field.field}
              label={field.label}
              align={field.multiline ? 'start' : 'center'}
              value={
                <DrawerEditableTextField
                  label={field.label}
                  value={formData[field.field]}
                  editable
                  density='inline'
                  emptyLabel={field.emptyLabel}
                  multiline={field.multiline}
                  maxLength={field.maxLength}
                  copyValue=''
                  onSave={value => {
                    if (
                      (field.field === 'displayName' ||
                        field.field === 'username') &&
                      !value?.trim()
                    ) {
                      throw new Error(`${field.label} is required`);
                    }
                    handleFieldChange(field.field, value ?? '');
                  }}
                />
              }
            />
          ))}
          <DrawerPropertyRow
            label='Photo'
            value={
              <ProfilePhotoAction
                onUpload={handleAvatarUpload}
                onUpdate={handleAvatarUpdate}
              />
            }
          />
        </div>
        <div className='flex min-h-7 min-w-0 items-center justify-between gap-2'>
          <SettingsStatusPill
            status={profileSaveStatus}
            className='min-w-0 truncate'
          />
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className={
              profileSaveStatus.error && !profileSaveStatus.saving
                ? undefined
                : 'invisible'
            }
            disabled={!profileSaveStatus.error || profileSaveStatus.saving}
            onClick={() => {
              setProfileSaveStatus(state => ({
                ...state,
                success: null,
                error: null,
              }));
              saveProfile(formData);
              flushSave();
            }}
          >
            Retry Save
          </Button>
        </div>
      </DrawerSection>
    );
  }

  return (
    <SettingsPanel
      title='Identity'
      description='Display name, username, image, and place details fans see.'
      actions={<SettingsStatusPill status={profileSaveStatus} />}
    >
      <div className='space-y-0 px-4 py-4 sm:px-5' style={PROFILE_LAYOUT_VARS}>
        <div className={PROFILE_ROW_CLASS}>
          <span className='pt-1 text-app text-primary-token'>
            Profile picture
          </span>
          <div className='flex justify-start sm:pt-0.5'>
            <AvatarUploadable
              src={artist.image_url}
              alt={artist.name || 'Profile photo'}
              name={artist.name || artist.handle}
              size='sm'
              uploadable
              showHoverOverlay
              onUpload={handleAvatarUpload}
              onSuccess={handleAvatarUpdate}
              onError={message => toast.error(message)}
              maxFileSize={AVATAR_MAX_FILE_SIZE_BYTES}
              acceptedTypes={SUPPORTED_IMAGE_MIME_TYPES}
            />
          </div>
        </div>
        {avatarQuality?.status === 'low' ? (
          <div className='pb-2 sm:pl-[calc(var(--profile-label-column-width)+1.25rem)]'>
            <div className='flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-secondary-token'>
              <AlertCircle
                className='mt-0.5 h-4 w-4 shrink-0 text-warning'
                aria-hidden='true'
              />
              <p>
                This photo is only {avatarQuality.width}x{avatarQuality.height}.
                Jovie profiles look best at 512x512 or higher, so upload a
                sharper image before this goes live at full size.
              </p>
            </div>
          </div>
        ) : null}

        <div className={PROFILE_ROW_CLASS}>
          <label
            htmlFor='displayName'
            className='pt-2 text-app text-primary-token'
          >
            Display name
          </label>
          <Input
            type='text'
            name='displayName'
            id='displayName'
            value={formData.displayName}
            onChange={e => handleFieldChange('displayName', e.target.value)}
            onBlur={() => flushSave()}
            placeholder='The name on your profile'
            className={`${PROFILE_FIELD_COLUMN_CLASS} ${PROFILE_INPUT_CLASS}`}
          />
        </div>

        <div className={PROFILE_ROW_CLASS}>
          <div>
            <label htmlFor='username' className='text-app text-primary-token'>
              Username
            </label>
            <p className='mt-0.5 text-app text-secondary-token'>
              Used in your profile URL
            </p>
          </div>
          <div className={`flex rounded-md ${PROFILE_FIELD_COLUMN_CLASS}`}>
            <span className='inline-flex select-none items-center rounded-l-lg border border-r-0 border-subtle bg-surface-0 px-3 text-app text-secondary-token'>
              {profileDomain}/
            </span>
            <Input
              type='text'
              name='username'
              id='username'
              data-1p-ignore
              autoComplete='off'
              value={formData.username}
              onChange={e => handleFieldChange('username', e.target.value)}
              onBlur={() => flushSave()}
              placeholder='Yourname'
              className={`min-w-0 flex-1 rounded-none rounded-r-lg border-l-0 ${PROFILE_INPUT_CLASS}`}
            />
          </div>
        </div>

        <div className={PROFILE_ROW_CLASS}>
          <div>
            <label htmlFor='location' className='text-app text-primary-token'>
              Current location
            </label>
            <p className='mt-0.5 text-app text-secondary-token'>
              Where you are based now
            </p>
          </div>
          <Input
            type='text'
            name='location'
            id='location'
            value={formData.location}
            onChange={e => handleFieldChange('location', e.target.value)}
            onBlur={() => flushSave()}
            placeholder='Los Angeles, CA' // ui-casing-allow: city placeholder example
            className={`${PROFILE_FIELD_COLUMN_CLASS} ${PROFILE_INPUT_CLASS}`}
          />
        </div>

        <div className={PROFILE_ROW_CLASS}>
          <div>
            <label htmlFor='hometown' className='text-app text-primary-token'>
              Hometown
            </label>
            <p className='mt-0.5 text-app text-secondary-token'>
              Where you are from if it differs from where you live now
            </p>
          </div>
          <Input
            type='text'
            name='hometown'
            id='hometown'
            value={formData.hometown}
            onChange={e => handleFieldChange('hometown', e.target.value)}
            onBlur={() => flushSave()}
            placeholder='Nashville, TN'
            className={`${PROFILE_FIELD_COLUMN_CLASS} ${PROFILE_INPUT_CLASS}`}
          />
        </div>

        <div className={PROFILE_ROW_CLASS}>
          <div>
            <label
              htmlFor='careerHighlights'
              className='text-app text-primary-token'
            >
              Career highlights
            </label>
            <p className='mt-0.5 text-app text-secondary-token'>
              Share your streaming milestones, press coverage, radio play,
              playlist history, and anything that makes your story unique. This
              helps Jovie write better pitches and recommendations.
            </p>
          </div>
          <div className={`relative ${PROFILE_FIELD_COLUMN_CLASS}`}>
            <textarea
              name='careerHighlights'
              id='careerHighlights'
              value={formData.careerHighlights}
              onChange={e =>
                handleFieldChange('careerHighlights', e.target.value)
              }
              onBlur={() => flushSave()}
              placeholder='E.g. 500K+ monthly listeners on Spotify, featured on New Music Friday twice, recent radio play on KCRW...' // ui-casing-allow: example placeholder with E.g.
              rows={4}
              maxLength={2000}
              className={`w-full resize-y ${PROFILE_INPUT_CLASS}`}
            />
            <span className='absolute bottom-2 right-3 text-2xs text-tertiary-token'>
              {formData.careerHighlights.length}/2000
            </span>
          </div>
        </div>
      </div>
    </SettingsPanel>
  );
}

function ProfilePhotoAction({
  onUpload,
  onUpdate,
}: Readonly<{
  onUpload: (file: File) => Promise<string>;
  onUpdate: (imageUrl: string) => Promise<void>;
}>) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadAndUpdate = useCallback(
    async (file: File) => {
      const imageUrl = await onUpload(file);
      await onUpdate(imageUrl);
      return imageUrl;
    },
    [onUpload, onUpdate]
  );
  const { isUploading, handleFileUpload } = useAvatarUpload({
    onUpload: uploadAndUpdate,
    onError: message => toast.error(message),
    maxFileSize: AVATAR_MAX_FILE_SIZE_BYTES,
    acceptedTypes: SUPPORTED_IMAGE_MIME_TYPES,
  });

  return (
    <>
      <Button
        type='button'
        variant='link'
        size='sm'
        disabled={isUploading}
        aria-busy={isUploading || undefined}
        onClick={() => fileInputRef.current?.click()}
      >
        {isUploading ? 'Updating Photo…' : 'Change Photo'}
      </Button>
      <HostDrawnInput
        ref={fileInputRef}
        type='file'
        accept={SUPPORTED_IMAGE_MIME_TYPES.join(',')}
        visuallyHidden
        tabIndex={-1}
        aria-label='Choose Profile Photo File'
        disabled={isUploading}
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) {
            void handleFileUpload(file);
          }
          event.target.value = '';
        }}
      />
    </>
  );
}

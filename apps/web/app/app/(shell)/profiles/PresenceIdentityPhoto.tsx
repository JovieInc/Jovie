'use client';

import { BookOpen, Globe2 } from 'lucide-react';
import { useState } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import {
  getPlatformIconMetadata,
  SocialIcon,
} from '@/components/atoms/SocialIcon';
import { SocialIconRowMark } from '@/components/atoms/SocialIconRowMark';
import { Avatar } from '@/components/molecules/Avatar';
import {
  getPresenceEntityName,
  getPresenceIdentityPhoto,
  getPresencePlatformLabel,
  identityPhotoAlt,
  identityPhotoSourceLabel,
  type PresenceIdentitySubject,
} from '@/lib/profile-surfaces/presence-identity';
import { shouldUseSocialIconRowMark } from '@/lib/social-icons/row-mark';
import { cn } from '@/lib/utils';

interface PresenceIdentityPhotoProps {
  readonly subject: PresenceIdentitySubject;
  readonly artistName: string;
  readonly size?: 'sm' | 'lg' | 'xl';
  readonly showSource?: boolean;
  readonly className?: string;
}

/**
 * A platform's brand glyph, or its initial when no official glyph exists
 * (Gaana, JOOX, FLO, Yandex Music, Audius, Qobuz…). Never SocialIcon's
 * generic link fallback, which reads as "unknown site" (JOV-7140).
 */
export function PresencePlatformGlyph({
  platform,
  label,
  className,
}: Readonly<{ platform: string; label: string; className?: string }>) {
  if (shouldUseSocialIconRowMark(platform)) {
    return <SocialIconRowMark platform={platform} className={className} />;
  }
  if (getPlatformIconMetadata(platform)) {
    return <SocialIcon platform={platform} className={className} aria-hidden />;
  }
  return (
    <span
      aria-hidden
      data-testid='presence-platform-monogram'
      className={cn(
        'inline-flex items-center justify-center rounded-sm border border-current text-3xs font-semibold leading-none',
        className
      )}
    >
      {label.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

function ProviderBadge({
  platform,
  label,
}: Readonly<{ platform: string; label: string }>) {
  const metadata = getPlatformIconMetadata(platform);
  return (
    <span
      className='absolute -bottom-0.5 -right-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-subtle bg-surface-1 text-primary-token'
      aria-hidden
    >
      <span
        className='inline-flex'
        style={metadata ? { color: `#${metadata.hex}` } : undefined}
      >
        <PresencePlatformGlyph
          platform={platform}
          label={label}
          className='h-2.5 w-2.5'
        />
      </span>
      <span className='sr-only'>{`${label} provider`}</span>
    </span>
  );
}

/**
 * The compact row's platform glyph, resolved like the Profiles brand icon:
 * Jovie, source and website rows have no social glyph, so they get their own
 * mark instead of SocialIcon's generic link fallback.
 */
function CompactPlatformGlyph({
  subject,
}: Readonly<{ subject: PresenceIdentitySubject }>) {
  if (subject.kind === 'jovie')
    return (
      <BrandLogo
        size='chrome'
        tone='color'
        rounded={false}
        aria-hidden
        className='h-3 w-3 [&_svg]:h-full [&_svg]:w-full'
      />
    );
  if (
    subject.kind === 'authority' &&
    !getPlatformIconMetadata(subject.platform)
  )
    return <BookOpen className='h-3 w-3' aria-hidden />;
  if (subject.kind === 'website')
    return <Globe2 className='h-3 w-3' aria-hidden />;
  // Leave the reserved slot empty for services without a published mark.
  if (
    !shouldUseSocialIconRowMark(subject.platform) &&
    !getPlatformIconMetadata(subject.platform)
  )
    return null;
  return (
    <PresencePlatformGlyph
      platform={subject.platform}
      label={getPresencePlatformLabel(subject)}
      className='h-full w-full'
    />
  );
}

export function PresenceIdentityPhoto({
  subject,
  artistName,
  size = 'lg',
  showSource = false,
  className,
}: PresenceIdentityPhotoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const source = getPresenceIdentityPhoto(subject);
  const photo =
    size === 'sm' && source.url && source.url === failedUrl
      ? { ...source, kind: 'missing' as const, url: null, verified: false }
      : source;
  const entityName = getPresenceEntityName(subject, artistName);
  const platformLabel = getPresencePlatformLabel(subject);
  const alt = identityPhotoAlt(
    entityName,
    platformLabel,
    size === 'sm' && photo.kind === 'generic'
      ? { ...photo, kind: 'missing', url: null }
      : photo
  );
  const showVerified = photo.verified && photo.kind === 'profile';
  // A compact row with no portrait shows where the profile lives, not the
  // artist's initials: every row of one artist would otherwise read as the
  // same "TW" monogram (Pen OMrP0: each row carries its platform mark).
  const compactPlatformMark = size === 'sm' && photo.kind !== 'profile';

  return (
    <span
      role='img'
      aria-label={alt}
      className={cn('relative inline-flex shrink-0', className)}
      onErrorCapture={
        size === 'sm' ? () => setFailedUrl(source.url) : undefined
      }
      data-testid='presence-identity-photo'
      data-photo-kind={photo.kind}
      data-photo-source={photo.source}
      data-photo-verified={showVerified ? 'true' : 'false'}
      data-photo-freshness={photo.freshness}
    >
      {compactPlatformMark ? (
        <span
          aria-hidden
          data-testid='presence-identity-platform-mark'
          className='inline-flex h-5 w-5 items-center justify-center text-secondary-token'
        >
          <CompactPlatformGlyph subject={subject} />
        </span>
      ) : (
        <Avatar
          key={`${photo.url ?? 'missing'}:${photo.observedAt ?? ''}`}
          src={size !== 'sm' || photo.kind === 'profile' ? photo.url : null}
          alt='' // The source-aware outer frame owns the accessible identity.
          name={entityName}
          size={size}
          shape={
            size === 'sm' || photo.kind !== 'generic' ? 'person' : 'artwork'
          }
          verified={false}
        />
      )}
      {size !== 'sm' ? (
        <ProviderBadge platform={subject.platform} label={platformLabel} />
      ) : null}
      {showSource ? (
        <span className='sr-only'>
          {identityPhotoSourceLabel(photo)}
          {photo.observedAt ? ` · Observed ${photo.observedAt}` : ''}
        </span>
      ) : null}
    </span>
  );
}

import {
  AudioWaveform,
  BookOpen,
  Cable,
  Globe2,
  Orbit,
  Share2,
} from 'lucide-react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import {
  getPlatformIconMetadata,
  SocialIcon,
} from '@/components/atoms/SocialIcon';
import { SocialIconRowMark } from '@/components/atoms/SocialIconRowMark';
import { getPresencePlatformLabel } from '@/lib/profile-surfaces/presence-identity';
import { shouldUseSocialIconRowMark } from '@/lib/social-icons/row-mark';
import { cn } from '@/lib/utils';
import type { ProfileWorkspaceRow } from './data';
import { PresencePlatformGlyph } from './PresenceIdentityPhoto';

export function ConnectionTypeGlyph({
  row,
  className,
}: Readonly<{
  row: ProfileWorkspaceRow;
  className?: string;
}>) {
  const iconClassName = cn('h-4 w-4', className);
  if (row.kind === 'connector')
    return <Cable className={iconClassName} aria-hidden />;
  if (row.kind === 'website')
    return <Globe2 className={iconClassName} aria-hidden />;
  if (row.kind === 'authority')
    return <BookOpen className={iconClassName} aria-hidden />;
  if (row.kind === 'dsp')
    return <AudioWaveform className={iconClassName} aria-hidden />;
  if (row.kind === 'social')
    return <Share2 className={iconClassName} aria-hidden />;
  return <Orbit className={iconClassName} aria-hidden />;
}

export function ConnectionBrandIcon({
  row,
  className,
  emphasized = false,
}: Readonly<{
  row: ProfileWorkspaceRow;
  className?: string;
  emphasized?: boolean;
}>) {
  if (row.rowType === 'connector')
    return (
      <ConnectionTypeGlyph
        row={row}
        className={cn('text-tertiary-token', className)}
      />
    );
  if (
    row.kind === 'website' ||
    (row.kind === 'authority' && !getPlatformIconMetadata(row.platform))
  ) {
    return (
      <ConnectionTypeGlyph
        row={row}
        className={cn('text-tertiary-token', className)}
      />
    );
  }
  if (row.kind === 'jovie') {
    return (
      <BrandLogo
        size='chrome'
        tone='color'
        rounded={false}
        aria-hidden
        className={cn('[&_svg]:h-full [&_svg]:w-full', className)}
      />
    );
  }
  if (shouldUseSocialIconRowMark(row.platform)) {
    return <SocialIconRowMark platform={row.platform} className={className} />;
  }

  const metadata = getPlatformIconMetadata(row.platform);
  if (!metadata) {
    // JOV-7140: a platform with no published brand glyph gets its initial,
    // never the generic link glyph that reads as "unknown site".
    const platformName = getPresencePlatformLabel(row);
    return (
      <span
        className={cn('inline-flex shrink-0 text-secondary-token', className)}
        aria-label={platformName}
        role='img'
      >
        <PresencePlatformGlyph
          platform={row.platform}
          label={platformName}
          className='h-full w-full'
        />
      </span>
    );
  }

  const revealClassName = emphasized
    ? 'absolute inset-0 opacity-100'
    : 'absolute inset-0 opacity-0 transition-opacity duration-fast motion-reduce:transition-none group-hover/connection-row:opacity-100 group-focus-visible/connection-row:opacity-100 group-aria-selected/connection-row:opacity-100';

  return (
    <span
      className={cn('relative inline-flex h-4 w-4 shrink-0', className)}
      aria-label={row.label}
      role='img'
    >
      <SocialIcon
        platform={row.platform}
        className='h-full w-full text-primary-token opacity-70'
      />
      <span
        className={revealClassName}
        style={{ color: `#${metadata.hex}` }}
        aria-hidden
      >
        <SocialIcon platform={row.platform} className='h-full w-full' />
      </span>
    </span>
  );
}

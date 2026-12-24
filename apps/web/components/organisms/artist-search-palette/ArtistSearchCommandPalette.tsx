'use client';

import {
  Button,
  CompositeField,
  Dialog,
  DialogContent,
  HostDrawnInput,
} from '@jovie/ui';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/atoms/Icon';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { requireDspDisplayName } from '@/lib/dsp-registry';
import {
  type AppleMusicArtistResult,
  type SpotifyArtistResult,
  useAppleMusicArtistSearchQuery,
  useArtistSearchQuery,
} from '@/lib/queries';
import { cn } from '@/lib/utils';
import { getInitials } from '@/lib/utils/initials';

type DspProvider = 'spotify' | 'apple_music';
type ArtistResult = SpotifyArtistResult | AppleMusicArtistResult;

function providerSearchConfig(provider: DspProvider) {
  const label = requireDspDisplayName(provider);
  if (provider === 'spotify') {
    return {
      accent: 'var(--color-brand-spotify)',
      label,
      platform: 'spotify' as const,
      placeholder: `Search ${label} artists...`,
      manualPlaceholder: 'https://open.spotify.com/artist/...',
      urlPattern: /(?:open\.)?spotify\.com\/artist\/([a-zA-Z0-9]{22})/,
    };
  }
  return {
    accent: 'var(--color-brand-apple)',
    label,
    platform: 'applemusic' as const,
    placeholder: `Search ${label} artists...`,
    manualPlaceholder: 'https://music.apple.com/artist/...',
    urlPattern: /music\.apple\.com\/[a-z]{2}\/artist\/[^/]+\/(\d+)/,
  };
}

const SKELETON_KEYS = ['skeleton-1', 'skeleton-2', 'skeleton-3'] as const;

// Widths vary per skeleton row for a more natural loading appearance
const SKELETON_NAME_WIDTHS = ['w-28', 'w-36', 'w-24'] as const;
const SKELETON_META_WIDTHS = ['w-20', 'w-16', 'w-24'] as const;

/** Module-scoped component: artist avatar with loading shimmer, error fallback, and placeholder */
function ArtistResultImage({
  imageUrl,
  name,
  platform,
}: {
  readonly imageUrl?: string;
  readonly name: string;
  readonly platform: 'spotify' | 'applemusic';
}) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setIsLoaded(false);
    setHasError(false);
  }, [imageUrl]);

  if (!imageUrl || hasError) {
    return (
      <div className='w-10 h-10 rounded-full bg-surface-2 overflow-hidden shrink-0 flex items-center justify-center'>
        {hasError && imageUrl ? (
          <span className='text-xs font-medium text-secondary-token select-none leading-none'>
            {getInitials(name)}
          </span>
        ) : (
          <SocialIcon
            platform={platform}
            className='w-5 h-5 text-tertiary-token'
          />
        )}
      </div>
    );
  }

  return (
    <div className='w-10 h-10 rounded-full bg-surface-3 overflow-hidden shrink-0 relative'>
      <Image
        src={imageUrl}
        alt={name}
        fill
        sizes='40px'
        className={cn(
          'object-cover transition-opacity duration-subtle',
          isLoaded ? 'opacity-100' : 'opacity-0'
        )}
        onLoad={() => setIsLoaded(true)}
        onError={() => setHasError(true)}
      />
      {!isLoaded && (
        <div
          className='absolute inset-0 rounded-full skeleton'
          aria-hidden='true'
        />
      )}
    </div>
  );
}

function formatFollowers(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M followers`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(0)}K followers`;
  }
  return `${count} followers`;
}

function getArtistMeta(artist: ArtistResult): string {
  const parts: string[] = [];
  if ('followers' in artist && artist.followers) {
    parts.push(formatFollowers(artist.followers));
  }
  if ('genres' in artist && artist.genres && artist.genres.length > 0) {
    parts.push(artist.genres.slice(0, 2).join(', '));
  }
  return parts.join(' · ');
}

function inferArtistNameFromUrl(
  url: string,
  provider: DspProvider
): string | null {
  if (provider !== 'apple_music') return null;
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const artistIndex = segments.indexOf('artist');
    const nameSegment = artistIndex >= 0 ? segments[artistIndex + 1] : null;
    if (!nameSegment) return null;
    const decoded = decodeURIComponent(nameSegment).replaceAll('-', ' ').trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

interface ArtistSearchCommandPaletteProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly provider: DspProvider;
  readonly onArtistSelect: (artist: ArtistResult) => void;
  readonly title?: string;
  readonly description?: string;
}

/**
 * Controlled shell. The body mounts only while the palette is open, so each
 * open starts with a clean search and manual link instead of a reset effect.
 */
export function ArtistSearchCommandPalette({
  open,
  onOpenChange,
  provider,
  onArtistSelect,
  title,
  description,
}: ArtistSearchCommandPaletteProps) {
  const config = providerSearchConfig(provider);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className='overflow-hidden rounded-2xl border border-(--app-shell-frame-seam) bg-(--app-shell-content-surface) p-0 shadow-popover sm:max-w-125'
        hideClose
      >
        <DialogPrimitive.Title className='sr-only'>
          {title || `Connect ${config.label}`}
        </DialogPrimitive.Title>
        <DialogPrimitive.Description className='sr-only'>
          {description || `Search for your artist profile on ${config.label}`}
        </DialogPrimitive.Description>

        {open ? (
          <ArtistSearchDialogBody
            provider={provider}
            onArtistSelect={onArtistSelect}
            onOpenChange={onOpenChange}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ArtistSearchDialogBody({
  provider,
  onArtistSelect,
  onOpenChange,
}: Pick<
  ArtistSearchCommandPaletteProps,
  'provider' | 'onArtistSelect' | 'onOpenChange'
>) {
  const config = providerSearchConfig(provider);
  const [manualUrl, setManualUrl] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Use the appropriate search hook based on provider
  const spotifySearch = useArtistSearchQuery({
    debounceMs: 300,
    limit: 5,
  });
  const appleMusicSearch = useAppleMusicArtistSearchQuery({
    debounceMs: 300,
    limit: 5,
  });

  const search = provider === 'spotify' ? spotifySearch : appleMusicSearch;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSelect = useCallback(
    (artist: ArtistResult) => {
      onArtistSelect(artist);
      onOpenChange(false);
    },
    [onArtistSelect, onOpenChange]
  );

  const handleManualSubmit = useCallback(() => {
    const url = manualUrl.trim();
    if (!url) return;

    const match = url.match(config.urlPattern);
    if (match?.[1]) {
      const inferredName =
        inferArtistNameFromUrl(url, provider) ?? `${config.label} artist`;
      // Create a synthetic artist result from the URL
      const syntheticArtist: ArtistResult =
        provider === 'spotify'
          ? ({
              id: match[1],
              name: inferredName,
              url,
              popularity: 0,
            } as SpotifyArtistResult)
          : ({
              id: match[1],
              name: inferredName,
              url,
            } as AppleMusicArtistResult);
      onArtistSelect(syntheticArtist);
      onOpenChange(false);
    }
  }, [
    manualUrl,
    config.label,
    config.urlPattern,
    provider,
    onArtistSelect,
    onOpenChange,
  ]);

  return (
    <Command
      className='flex flex-col divide-y divide-(--app-shell-frame-seam)'
      label={`Search ${config.label} artists`}
    >
      {/* Search input */}
      <div className='px-4 py-3'>
        <CompositeField shape='md' size='sm' surface='field' className='w-full'>
          <div
            className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full'
            style={{
              backgroundColor: `color-mix(in oklab, ${config.accent} 12%, transparent)`,
              color: config.accent,
            }}
          >
            <SocialIcon platform={config.platform} className='h-4 w-4' />
          </div>
          <div className='flex min-w-0 flex-1 text-sm text-primary-token'>
            <Command.Input
              ref={inputRef}
              placeholder={config.placeholder}
              aria-label={`Search ${config.label} artists`}
              className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-tertiary-token'
              onValueChange={(value: string) => search.search(value)}
            />
          </div>
          {search.state === 'loading' && (
            <Icon
              name='Loader2'
              className='h-4 w-4 animate-spin text-tertiary-token shrink-0'
            />
          )}
        </CompositeField>
      </div>

      {/* Results */}
      <Command.List className='max-h-75 overflow-y-auto px-2 py-2'>
        {search.state === 'loading' && search.results.length === 0 && (
          <output
            className='block p-3 space-y-2'
            aria-label='Loading Search Results'
          >
            {SKELETON_KEYS.map((key, index) => (
              <div
                key={key}
                className='flex items-center gap-3 rounded-xl border border-(--app-shell-frame-seam) bg-surface-1 px-4 py-2.5'
              >
                <div className='w-10 h-10 rounded-full skeleton shrink-0' />
                <div className='flex-1 space-y-1.5'>
                  <div
                    className={cn(
                      'h-4 rounded skeleton',
                      SKELETON_NAME_WIDTHS[index]
                    )}
                  />
                  <div
                    className={cn(
                      'h-3 rounded skeleton',
                      SKELETON_META_WIDTHS[index]
                    )}
                  />
                </div>
              </div>
            ))}
          </output>
        )}

        <Command.Empty className='py-8 text-center'>
          {search.state === 'error' && (
            <p className='text-sm text-error'>
              {search.error || 'Search failed'}
            </p>
          )}
          {search.state === 'empty' && (
            <div>
              <Icon
                name='Search'
                className='mx-auto h-8 w-8 text-tertiary-token/50 mb-2'
              />
              <p className='text-sm text-pretty text-secondary-token'>
                No artists found
              </p>
              <p className='mt-1 text-pretty text-xs text-tertiary-token'>
                Try a different name or paste a link below
              </p>
            </div>
          )}
        </Command.Empty>

        {search.results.length > 0 && (
          <Command.Group>
            {search.results.map(artist => (
              <Command.Item
                key={artist.id}
                value={`${artist.name} ${artist.id}`}
                onSelect={() => handleSelect(artist)}
                className={cn(
                  'mb-1 flex cursor-pointer items-center gap-3 rounded-xl border border-transparent px-4 py-2.5 transition-colors last:mb-0',
                  'data-[selected=true]:border-(--app-shell-frame-seam) data-[selected=true]:bg-surface-1 hover:bg-surface-2/50'
                )}
              >
                <ArtistResultImage
                  imageUrl={artist.imageUrl}
                  name={artist.name}
                  platform={config.platform}
                />

                <div className='flex-1 min-w-0'>
                  <div className='font-medium text-sm text-primary-token truncate'>
                    {artist.name}
                  </div>
                  <div className='text-xs text-tertiary-token'>
                    {getArtistMeta(artist)}
                  </div>
                </div>

                {'verified' in artist && artist.verified && (
                  <div className='shrink-0' style={{ color: config.accent }}>
                    <Icon name='BadgeCheck' className='w-4 h-4' />
                  </div>
                )}
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>

      {/* Manual URL input */}
      <div className='px-4 py-3'>
        <div className='flex items-center gap-2 text-xs text-tertiary-token mb-2'>
          <div className='flex-1 h-px bg-subtle' />
          <span>Or paste a link</span>
          <div className='flex-1 h-px bg-subtle' />
        </div>
        <div className='flex items-center gap-2'>
          <div className='min-w-0 flex-1 text-xs text-primary-token'>
            <CompositeField
              shape='md'
              size='sm'
              surface='field'
              className='w-full'
            >
              <HostDrawnInput
                type='url'
                value={manualUrl}
                onChange={e => setManualUrl(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleManualSubmit();
                  }
                }}
                placeholder={config.manualPlaceholder}
                aria-label={`${config.label} artist link`}
                data-testid='artist-search-manual-input'
                className='min-w-0 flex-1'
              />
            </CompositeField>
          </div>
          <span className='shrink-0'>
            <Button
              type='button'
              size='sm'
              onClick={handleManualSubmit}
              disabled={!manualUrl.trim()}
              data-testid='artist-search-manual-submit'
            >
              Connect
            </Button>
          </span>
        </div>
      </div>
    </Command>
  );
}

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@jovie/ui';
import { Plus, Search } from 'lucide-react';

import {
  getPlatformIconMetadata,
  SocialIcon,
} from '@/components/atoms/SocialIcon';
import { NEUTRAL_BRAND_FALLBACK_HEX } from '@/constants/platforms/brand-colors';
import { getContrastTextOnBrand } from '@/lib/utils/color';

import {
  ARTIST_SEARCH_PLATFORMS,
  type ArtistSearchProvider,
  PLATFORM_OPTIONS,
} from './universalLinkInput.constants';
import { type CursorPosition } from './useInputFocusController';

function brandHexFor(icon: string): string {
  const meta = getPlatformIconMetadata(icon);
  return `#${meta?.hex || NEUTRAL_BRAND_FALLBACK_HEX}`;
}

type PlatformOption = (typeof PLATFORM_OPTIONS)[number];

interface PlatformSelectorProps {
  readonly onPlatformSelect: (option: PlatformOption) => void;
  readonly onArtistSearchSelect: (provider: ArtistSearchProvider) => void;
  readonly onRestoreFocus: (cursor?: CursorPosition) => void;
  readonly disabled?: boolean;
}

export function UniversalLinkInputPlatformSelector({
  onPlatformSelect,
  onArtistSearchSelect,
  onRestoreFocus,
  disabled = false,
}: PlatformSelectorProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <IconButton
          variant='surface'
          size='lg'
          disabled={disabled}
          className='shrink-0 focus-visible:z-10'
          aria-label='Add Link From Platform'
        >
          <Plus className='h-4 w-4' aria-hidden='true' />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        onCloseAutoFocus={event => {
          event.preventDefault();
          onRestoreFocus('end');
        }}
      >
        {ARTIST_SEARCH_PLATFORMS.map(platform => {
          const hex = brandHexFor(platform.icon);

          return (
            <DropdownMenuItem
              key={platform.id}
              onSelect={() => onArtistSearchSelect(platform.provider)}
            >
              <div
                className='flex items-center justify-center h-7 w-7 rounded-lg sm:h-5 sm:w-5 sm:rounded'
                style={{
                  backgroundColor: hex,
                  color: getContrastTextOnBrand(hex),
                }}
              >
                <SocialIcon
                  platform={platform.icon}
                  className='h-4 w-4 sm:h-3 sm:w-3'
                />
              </div>
              <span>{platform.name}</span>
              <Search className='h-4 w-4 text-tertiary-token ml-auto sm:h-3 sm:w-3' />
            </DropdownMenuItem>
          );
        })}

        <DropdownMenuSeparator />

        {PLATFORM_OPTIONS.map(platform => {
          const hex = brandHexFor(platform.icon);
          return (
            <DropdownMenuItem
              key={platform.id}
              onSelect={() => onPlatformSelect(platform)}
            >
              <div
                className='flex items-center justify-center h-7 w-7 rounded-lg sm:h-5 sm:w-5 sm:rounded'
                style={{
                  backgroundColor: hex,
                  color: getContrastTextOnBrand(hex),
                }}
              >
                <SocialIcon
                  platform={platform.icon}
                  className='h-4 w-4 sm:h-3 sm:w-3'
                />
              </div>
              <span>{platform.name}</span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

'use client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  PlainButton,
} from '@jovie/ui';
import { Check, Copy, Ellipsis, Link2 } from 'lucide-react';
import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import { SeekBar } from '@/components/atoms/SeekBar';
import {
  getPlatformIconMetadata,
  SocialIcon,
} from '@/components/atoms/SocialIcon';
import { AudioPlayButton } from '@/components/shell/AudioPlayControl';
import { useClipboard } from '@/hooks/useClipboard';
import type { RailPrimary, RailRow, RailSection } from './entityRailDefinition';

function CopyLink({ url }: { url: string }) {
  const { copy, isSuccess } = useClipboard();
  return (
    <IconButton
      size='sm'
      variant='inline'
      aria-label='Copy Link'
      onClick={() => void copy(url)}
    >
      {isSuccess ? <Check /> : <Copy />}
    </IconButton>
  );
}

export function Primary({ primary }: { primary: RailPrimary }) {
  if (primary.kind === 'value')
    return primary.value.trim() ? (
      <div className='flex h-9 shrink-0 items-center justify-between gap-2'>
        <span className='truncate' title={primary.value}>
          {primary.value}
        </span>
        <CopyLink url={primary.value} />
      </div>
    ) : null;
  if ('onOpen' in primary)
    return (
      <PlainButton
        type='button'
        className='h-9 w-full truncate rounded-full bg-surface-2 px-3 text-left'
        title={primary.title}
        onClick={primary.onOpen}
      >
        {primary.title}
      </PlainButton>
    );
  if (!primary.url) return null;
  return (
    <div className='flex h-9 shrink-0 items-center gap-2 rounded-full bg-surface-2 pl-3 pr-1'>
      <a
        className='min-w-0 flex-1 truncate'
        href={primary.url}
        target='_blank'
        rel='noopener noreferrer'
      >
        {primary.kind === 'item'
          ? primary.title
          : primary.url.replace(/^https?:\/\//, '')}
      </a>
      <CopyLink url={primary.url} />
    </div>
  );
}
export function ListRow({ row }: { row: RailRow }) {
  const { copy } = useClipboard();
  return (
    <div className='group/row flex h-12 items-center'>
      <a
        href={row.url}
        target='_blank'
        rel='noopener noreferrer'
        className='flex h-full min-w-0 flex-1 items-center gap-3 focus-visible:ring-2 focus-visible:ring-ring/55'
      >
        <span className='grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 grayscale group-hover/row:grayscale-0'>
          {row.provider ? (
            getPlatformIconMetadata(row.provider) ? (
              <SocialIcon platform={row.provider} size={20} aria-hidden />
            ) : (
              <ProviderIcon provider={row.provider} />
            )
          ) : (
            <Link2 size={16} />
          )}
        </span>
        <span className='truncate'>{row.label}</span>
      </a>
      <DropdownMenu>
        <div className='[@media(hover:hover)]:opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 '>
          <DropdownMenuTrigger asChild>
            <IconButton
              size='sm'
              variant='ghost'
              aria-label={row.label + ' actions'}
            >
              <Ellipsis />
            </IconButton>
          </DropdownMenuTrigger>
        </div>
        <DropdownMenuContent align='end'>
          <DropdownMenuItem asChild>
            <a href={row.url} target='_blank' rel='noopener noreferrer'>
              Open
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copy(row.url)}>
            Copy Link
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function RailMedia({ section }: { readonly section: RailSection }) {
  if ('audio' in section) {
    const { isPlaying, currentTime, duration, onToggle, onSeek } =
      section.audio;
    return (
      <div className='flex h-12 items-center gap-3'>
        <AudioPlayButton isPlaying={isPlaying} onClick={onToggle} />
        <SeekBar
          currentTime={currentTime}
          duration={duration}
          onSeek={onSeek}
        />
      </div>
    );
  }
  if ('entries' in section)
    return section.entries.map(entry => (
      <PlainButton
        key={entry.label}
        className='block h-12 w-full truncate text-left'
        type='button'
        onClick={entry.open}
      >
        {entry.label}
      </PlainButton>
    ));
  if ('counts' in section)
    return section.counts.map(item => (
      <div
        className='flex h-12 items-center justify-between gap-2'
        key={item.label}
      >
        <span className='truncate'>{item.label}</span>
        <span className='tabular-nums'>{item.value.toLocaleString()}</span>
      </div>
    ));
  return null;
}

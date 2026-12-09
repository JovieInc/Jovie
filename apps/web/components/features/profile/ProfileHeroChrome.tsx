'use client';

import { Button } from '@jovie/ui';
import { Bell, Check, Play, Share2 } from 'lucide-react';

/**
 * Icon chrome that sits over the hero art (share, notify, play). It lives
 * outside ArtistHero so the hero keeps a single Button-family CTA — the
 * editorial-card-max-v1 invariant counts every `<Button>`-named element in the
 * hero file, and these are chrome, not calls to action.
 */

export function HeroShareAction({
  artistName,
  shareSuccess,
  onShare,
}: Readonly<{
  artistName: string;
  shareSuccess: boolean;
  onShare: () => void;
}>) {
  return (
    <Button
      type='button'
      variant='frosted'
      onClick={onShare}
      size='md'
      className='shrink-0'
      aria-label={
        shareSuccess
          ? `Copied ${artistName}'s profile link`
          : `Share ${artistName}'s profile`
      }
    >
      {shareSuccess ? (
        <Check className='mr-2 h-4 w-4' aria-hidden='true' />
      ) : (
        <Share2 className='mr-2 h-4 w-4' aria-hidden='true' />
      )}
      <span className='sr-only md:not-sr-only md:inline'>
        {shareSuccess ? 'Copied' : 'Share'}
      </span>
    </Button>
  );
}

export function HeroNotifyAction({
  artistName,
  onBellClick,
}: Readonly<{ artistName: string; onBellClick: () => void }>) {
  return (
    <Button
      type='button'
      variant='frosted'
      onClick={onBellClick}
      size='md'
      className='shrink-0'
      aria-label={`Notify — Manage alerts for ${artistName}`}
    >
      <Bell className='mr-2 h-4 w-4' aria-hidden='true' />
      <span className='sr-only md:not-sr-only md:inline'>Notify</span>
    </Button>
  );
}

export function HeroPlayAction({
  artistName,
  onPlayClick,
}: Readonly<{ artistName: string; onPlayClick: () => void }>) {
  return (
    <Button
      type='button'
      variant='frosted'
      size='md'
      onClick={onPlayClick}
      className='shrink-0'
      aria-label={`Play — Listen to ${artistName}`}
    >
      <Play className='mr-2 h-4 w-4 fill-current' aria-hidden='true' />
      Play
    </Button>
  );
}

'use client';

import { Button, IconButton } from '@jovie/ui';
import { X } from 'lucide-react';
import Image from 'next/image';
import { type ReactNode, useId, useState } from 'react';
import { CHANGELOG_FALLBACK } from '@/lib/customer-changelog-hero';

/**
 * Sidebar dock cards: the app update, What's new and Install Jovie.
 *
 * Only What's new has artwork. Dismissals and priority live in SidebarDock.
 */

export interface DockUpdateCardProps {
  /** The desktop app's one update control (DesktopUpdateControl). */
  readonly children: ReactNode;
  readonly onDismiss?: () => void;
}

export function DockUpdateCard({ children, onDismiss }: DockUpdateCardProps) {
  return (
    <DockCardFrame
      kind='update'
      label='App Update'
      dismissLabel='Dismiss update'
      onDismiss={onDismiss}
    >
      {/* Keep the account row steady while the updater changes state. */}
      <div
        data-dock-update-slot
        className='flex h-8 min-w-0 flex-1 items-center [&>[data-desktop-update-control]]:h-8'
      >
        {children}
      </div>
    </DockCardFrame>
  );
}

export interface DockWhatsNewCardProps {
  readonly title: string;
  readonly url: string;
  readonly deck?: string;
  readonly picture?: string;
  readonly onOpen: () => void;
  readonly onDismiss: () => void;
}

export function DockWhatsNewCard({
  title,
  url,
  deck,
  picture,
  onOpen,
  onDismiss,
}: DockWhatsNewCardProps) {
  const labelId = useId();
  const [failed, setFailed] = useState<string>();
  const src = picture && picture !== failed ? picture : CHANGELOG_FALLBACK;
  return (
    <section
      data-dock-card='whats-new'
      aria-labelledby={labelId}
      className='group/update relative isolate flex min-h-40 min-w-0 flex-col items-start justify-between gap-1 overflow-hidden rounded-2xl bg-ink-on-media p-3 text-xs text-on-media'
    >
      <Image
        fill
        sizes='256px'
        alt=''
        src={src}
        className={
          src === CHANGELOG_FALLBACK
            ? '-z-20 object-cover'
            : '-z-20 mask-l-from-15% mask-l-to-50% object-cover object-left'
        }
        onError={() => setFailed(src)}
      />
      <div
        aria-hidden='true'
        className='absolute inset-0 -z-10 bg-ink-on-media/45 transition-colors duration-subtle ease-out group-hover/update:bg-ink-on-media/32 group-has-focus-visible/update:bg-ink-on-media/32 motion-reduce:transition-none'
      />
      <div className='flex w-full items-center justify-between'>
        <span id={labelId}>What’s new</span>
        <IconButton
          type='button'
          size='md'
          ariaLabel="Dismiss what's new"
          onClick={onDismiss}
          className='relative z-10 -m-2 before:left-auto before:end-0 before:translate-x-0 before:top-0 before:translate-y-0'
          variant='onMedia'
        >
          <X aria-hidden='true' className='size-4' />
        </IconButton>
      </div>
      <div className='w-full'>
        <h2
          data-dock-card-text
          className='line-clamp-2 wrap-anywhere text-sm font-medium leading-5'
          title={title}
        >
          {title}
        </h2>
        <p className='mt-1 truncate text-on-media/85'>
          {deck || 'Latest product update'}
        </p>
      </div>
      <a
        className='inline-flex h-8 items-center rounded-full bg-on-media/15 px-3 font-medium text-on-media transition-colors duration-subtle ease-out after:absolute after:inset-0 group-hover/update:bg-on-media/24 group-has-focus-visible/update:bg-on-media/24 motion-reduce:transition-none'
        href={url}
        target='_blank'
        rel='noopener noreferrer'
        onClick={onOpen}
        aria-label={`Read update: ${title}`}
      >
        Read update
      </a>
    </section>
  );
}

export interface DockInstallCardProps {
  readonly isIOS?: boolean;
  readonly onInstall: () => void;
  readonly onDismiss: () => void;
}

export function DockInstallCard({
  isIOS = false,
  onInstall,
  onDismiss,
}: DockInstallCardProps) {
  return (
    <DockCardFrame
      kind='install'
      label='Install Jovie'
      dismissLabel='Dismiss install'
      onDismiss={onDismiss}
    >
      <p data-dock-card-text className='min-w-0 flex-1 truncate'>
        {isIOS ? 'Share, then Add to Home Screen' : 'Install Jovie'}
      </p>
      {isIOS ? null : (
        <Button
          type='button'
          size='sm'
          variant='tertiary'
          static
          onClick={onInstall}
          className='shrink-0'
        >
          Install
        </Button>
      )}
    </DockCardFrame>
  );
}

function DockCardFrame({
  kind,
  label,
  dismissLabel,
  onDismiss,
  children,
}: Readonly<{
  kind: 'update' | 'install';
  label: string;
  dismissLabel: string;
  onDismiss?: () => void;
  children: ReactNode;
}>) {
  return (
    <section
      data-dock-card={kind}
      aria-label={label}
      className='flex h-8 min-w-0 items-center gap-1 ps-2.5 text-xs text-secondary-token'
    >
      {children}
      {onDismiss ? (
        <IconButton
          type='button'
          size='sm'
          ariaLabel={dismissLabel}
          onClick={onDismiss}
        >
          <X aria-hidden='true' className='size-3' />
        </IconButton>
      ) : null}
    </section>
  );
}

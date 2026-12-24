'use client';

import { Button, IconButton } from '@jovie/ui';
import { X } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { APP_ROUTES } from '@/constants/routes';

/**
 * Sidebar dock cards: the app update, What's new and Install Jovie.
 *
 * The dock shows one card at a time. Each is one line of text and one quiet
 * action on the sidebar's own surface, with no fill, border or image, so the
 * footer never outshouts the page. Dismissals persist in the caller.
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
  readonly onOpen: () => void;
  readonly onDismiss: () => void;
}

export function DockWhatsNewCard({
  title,
  onOpen,
  onDismiss,
}: DockWhatsNewCardProps) {
  return (
    <DockCardFrame
      kind='whats-new'
      label="What's New"
      dismissLabel="Dismiss what's new"
      onDismiss={onDismiss}
    >
      <p data-dock-card-text className='min-w-0 flex-1 truncate' title={title}>
        <span className='sr-only'>What’s new: </span>
        {title}
      </p>
      <Button asChild size='sm' variant='tertiary' static className='shrink-0'>
        <Link
          href={APP_ROUTES.CHANGELOG}
          prefetch={false}
          onClick={onOpen}
          aria-label={`Read update: ${title}`}
        >
          Read
        </Link>
      </Button>
    </DockCardFrame>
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
  kind: 'update' | 'whats-new' | 'install';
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

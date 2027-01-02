'use client';

import { Button, IconButton } from '@jovie/ui';
import { Download, Monitor, X } from 'lucide-react';
import Image from 'next/image';
import { type ReactNode, useId, useState } from 'react';
import { CHANGELOG_FALLBACK } from '@/lib/customer-changelog-hero';
import {
  buildDesktopAuthDeepLink,
  getDesktopAuthReturnProtocolForOrigin,
} from '@/lib/desktop/auth-return';
import { getDesktopUpdatesBridge } from '@/lib/desktop/desktop-updates';
import { isElectronRuntime } from '@/lib/desktop/electron-runtime';
import { getDesktopOpenRoute } from '@/lib/desktop/open-route';
import {
  getSidebarNavIconClassName,
  getSidebarNavRowClassName,
} from './SidebarNavItem';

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
      className='relative isolate flex min-h-40 min-w-0 flex-col items-start justify-between gap-1 overflow-hidden rounded-xl bg-ink-on-media p-3 text-xs text-on-media'
    >
      <Image
        fill
        sizes='320px'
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
        className='absolute inset-0 -z-10 bg-ink-on-media/50'
      />
      <div className='flex w-full items-center justify-between'>
        <span id={labelId}>What’s new</span>
        <IconButton
          type='button'
          size='sm'
          ariaLabel="Dismiss what's new"
          onClick={onDismiss}
          className='relative z-10'
          variant='frosted'
        >
          <X aria-hidden='true' className='size-3' />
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
      <Button
        asChild
        size='sm'
        variant='secondary'
        static
        className='static before:hidden after:absolute after:inset-0'
      >
        <a
          href={url}
          target='_blank'
          rel='noopener noreferrer'
          onClick={onOpen}
          aria-label={`Read update: ${title}`}
        >
          Read update
        </a>
      </Button>
    </section>
  );
}

export interface DockInstallCardProps {
  readonly isIOS?: boolean;
  readonly onInstall: () => void;
  readonly onDismiss: () => void;
}

type DesktopOpenProps = {
  readonly desktopRoute: string;
  readonly onDismiss: () => void;
};

function DockDesktopOpen({ desktopRoute, onDismiss }: DesktopOpenProps) {
  const [showDownload, setShowDownload] = useState(false);
  if (!globalThis.location || isElectronRuntime() || getDesktopUpdatesBridge())
    return null;
  const protocol = getDesktopAuthReturnProtocolForOrigin(
    globalThis.location.origin
  );
  const row = getSidebarNavRowClassName({
    calm: true,
    className:
      'press h-auto min-h-(--app-shell-sidebar-row-height) pe-(--app-shell-sidebar-icon-gap)! text-secondary-token focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-accent-blue-text) pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:-inset-y-2',
  });
  const icon = getSidebarNavIconClassName({ className: 'text-tertiary-token' });

  return (
    <DockCardFrame
      kind='desktop'
      label='Jovie Desktop'
      dismissLabel='Dismiss desktop app prompt'
      onDismiss={onDismiss}
    >
      <div className='flex min-w-0 flex-1 flex-col-reverse'>
        <a
          href={buildDesktopAuthDeepLink(desktopRoute, protocol)}
          className={row}
          onClick={event => {
            const { pathname, search } = globalThis.location;
            const currentRoute = getDesktopOpenRoute(
              pathname,
              new URLSearchParams(search)
            );
            if (
              !currentRoute ||
              isElectronRuntime() ||
              getDesktopUpdatesBridge()
            ) {
              event.preventDefault();
              return;
            }
            event.currentTarget.href = buildDesktopAuthDeepLink(
              currentRoute,
              protocol
            );
            setShowDownload(true);
          }}
        >
          <Monitor className={icon} aria-hidden='true' />
          <span className='col-span-2'>Open in desktop app</span>
        </a>
        <div aria-live='polite' className='pointer-coarse:not-empty:mb-4'>
          {showDownload ? (
            <a href='/api/desktop/download' download className={row}>
              <Download className={icon} aria-hidden='true' />
              <span className='col-span-2'>Download for Mac</span>
            </a>
          ) : null}
        </div>
      </div>
    </DockCardFrame>
  );
}

export type DockInstallAction = DockInstallCardProps | DesktopOpenProps;

export function DockInstallCard(props: DockInstallAction) {
  if ('desktopRoute' in props) {
    return <DockDesktopOpen key={props.desktopRoute} {...props} />;
  }
  const { isIOS, onInstall, onDismiss } = props;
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
  kind: 'update' | 'install' | 'desktop';
  label: string;
  dismissLabel: string;
  onDismiss?: () => void;
  children: ReactNode;
}>) {
  return (
    <section
      data-dock-card={kind}
      aria-label={label}
      className={
        kind === 'desktop'
          ? '-ms-3 flex min-w-0 items-end gap-2.5 pt-2'
          : 'flex h-8 min-w-0 items-center gap-1 ps-2.5 text-xs text-secondary-token'
      }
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

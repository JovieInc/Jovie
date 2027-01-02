'use client';

import dynamic from 'next/dynamic';
import { usePathname, useSearchParams } from 'next/navigation';
import { type ComponentProps, useEffect, useState } from 'react';
import { useOUpdates } from '@/components/organisms/o-presence/useOUpdates';
import { UserButton } from '@/components/organisms/user-button';
import {
  SidebarDock,
  type SidebarDockProps,
  type SidebarDockUpdateControl,
  sidebarDockDismissedUpdateKey,
} from '@/components/shell/SidebarDock';
import { SidebarOPresence } from '@/components/shell/SidebarOPresence';
import {
  usePublishSidebarDockStatus,
  useSidebarDockStatus,
} from '@/components/shell/sidebar-dock-status';
import { APP_ROUTES } from '@/constants/routes';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import type { BrandVariant } from '@/lib/brand/tokens';
import type { DesktopUpdateControlState } from '@/lib/desktop/desktop-update-control-state';
import { getDesktopOpenRoute } from '@/lib/desktop/open-route';
import { useDesktopUpdateState } from '@/lib/desktop/useDesktopUpdateState';
import {
  isWhatsNewActionComplete,
  parseWhatsNewFeed,
  WHATS_NEW_PATH,
  type WhatsNewEntry,
  type WhatsNewUserState,
} from '@/lib/whats-new';
import { requestFullAudioPlayer } from './audio-chrome-state';
import {
  OPresenceProvider,
  useOPresence,
} from './o-presence/OPresenceProvider';
import { useOHandoff } from './o-presence/useOHandoff';
import {
  selectNowPlaying,
  useTrackAudioActions,
  useTrackAudioSnapshot,
} from './release-sidebar/useTrackAudioSnapshot';

// Desktop-only: keep the control (and the morph button it
// pulls in) out of every browser tab's shell chunk. The dock card reserves
// the row, so the late chunk cannot shift the footer.
// The floating composer carries the whole chat input, so it loads on the first
// open only. It renders nothing until then, so idle shells ship none of it.
const OFloatingComposer = dynamic(
  () => import('./o-presence/OFloatingComposer'),
  { ssr: false }
);

const DesktopUpdateControl = dynamic(() =>
  import('./desktop-update/DesktopUpdateControl').then(mod => ({
    default: mod.DesktopUpdateControl,
  }))
);

/** Status the dock needs before the control's chunk is in. */
const UPDATE_CONTROL_NOTICE: Record<
  Exclude<DesktopUpdateControlState['kind'], 'hidden'>,
  string
> = {
  checking: 'Checking for updates',
  available: 'Update available',
  downloading: 'Downloading update',
  ready: 'Restart to update',
  restarting: 'Restarting to update',
  failed: 'Update failed',
  offline: 'Update paused, no connection',
};

/**
 * Footer only: the dock cards and the O. It adapts the existing updater,
 * changelog projection, audio player and PWA hook, and publishes the icon-rail
 * status to the identity row through context, so nothing above the footer
 * re-renders with it.
 */
export function SidebarDockBridge(
  props: ComponentProps<typeof SidebarDockBridgeInner>
) {
  return (
    <OPresenceProvider>
      <SidebarDockBridgeInner {...props} />
    </OPresenceProvider>
  );
}

function SidebarDockBridgeInner({
  userId,
  collapsed,
  penRail = false,
  canSwitchWorkspaces = false,
  showEditorial = true,
  profileHref,
  fetchImpl = fetch,
  userState,
  oHref = APP_ROUTES.CHAT,
  variant = 'jovie',
}: {
  readonly fetchImpl?: typeof fetch;
  readonly userId: string;
  readonly userState?: WhatsNewUserState;
  readonly collapsed: boolean;
  readonly penRail?: boolean;
  readonly canSwitchWorkspaces?: boolean;
  readonly showEditorial?: boolean;
  readonly profileHref?: string;
  /** Where the O leads: the main chat page of the current workspace. */
  readonly oHref?: string;
  readonly variant?: BrandVariant;
}) {
  useOHandoff();
  const publishStatus = usePublishSidebarDockStatus();
  const dockStatus = useSidebarDockStatus();
  const [dismissedReadyVersion, setDismissedReadyVersion] = useState<string>();
  const dismissedUpdateKey = sidebarDockDismissedUpdateKey(userId);
  useEffect(() => {
    try {
      setDismissedReadyVersion(
        globalThis.localStorage.getItem(dismissedUpdateKey) ?? undefined
      );
    } catch {
      setDismissedReadyVersion(undefined);
    }
  }, [dismissedUpdateKey]);
  const updateControl = useDesktopUpdateState();
  const readyVersion =
    updateControl.state.kind === 'ready'
      ? updateControl.state.version
      : undefined;
  const { update: oUpdate, clear: clearOUpdate } = useOUpdates();
  const updateControlKind = updateControl.state.kind;
  const dockUpdateControl: SidebarDockUpdateControl =
    updateControlKind === 'hidden' ||
    (readyVersion !== undefined && readyVersion === dismissedReadyVersion)
      ? { visible: false, label: null, urgent: false, node: null }
      : {
          visible: true,
          label: UPDATE_CONTROL_NOTICE[updateControlKind],
          urgent: updateControlKind === 'failed',
          onDismiss: readyVersion
            ? () => {
                setDismissedReadyVersion(readyVersion);
                try {
                  globalThis.localStorage.setItem(
                    dismissedUpdateKey,
                    readyVersion
                  );
                } catch {
                  /* In-memory dismissal still works. */
                }
              }
            : undefined,
          node: (
            <DesktopUpdateControl
              state={updateControl.state}
              onDownload={updateControl.download}
              onRestart={updateControl.restart}
              onRetry={updateControl.retry}
            />
          ),
        };
  const pwa = usePWAInstall();
  const pathname = usePathname();
  const search = useSearchParams();
  const desktopRoute =
    pwa.canOpenDesktop && userId && penRail && !collapsed && variant === 'jovie'
      ? getDesktopOpenRoute(pathname, search)
      : null;
  let install: SidebarDockProps['install'];
  if (desktopRoute) {
    install = { desktopRoute, onDismiss: pwa.dismissDesktop };
  } else if (pwa.canPrompt && !pwa.isInstalled) {
    install = {
      isIOS: pwa.isIOS,
      onInstall: pwa.isIOS ? pwa.dismiss : () => void pwa.install(),
      onDismiss: pwa.dismiss,
    };
  }
  const {
    state: oState,
    nowPlaying,
    floating,
    focusPageComposer,
  } = useOPresence();
  // Ovie's chat page can't take a sent message yet (its `?q=` start waits on
  // an admin visual-capture producer), so in Ovie the O stays the chat link.
  const floatingAvailable =
    floating.available && oHref !== APP_ROUTES.ADMIN_CHAT;
  // Mount the composer on its first open and keep it for its close animation.
  const [composerLoaded, setComposerLoaded] = useState(false);
  if (floating.open && !composerLoaded) setComposerLoaded(true);
  const { activeTrackId, trackTitle } = useTrackAudioSnapshot(selectNowPlaying);
  const { toggleTrack, stop } = useTrackAudioActions();
  const [release, setRelease] = useState<WhatsNewEntry | null>(null);

  useEffect(() => {
    if (!userId || !showEditorial) return;
    const controller = new AbortController();
    void fetchImpl(WHATS_NEW_PATH, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then(response => (response.ok ? response.json() : null))
      .then(value => {
        if (!controller.signal.aborted)
          setRelease(parseWhatsNewFeed(value)?.entries[0] ?? null);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [userId, fetchImpl, showEditorial]);

  const updating =
    updateControlKind === 'checking' || updateControlKind === 'downloading';
  const renderAccount = (
    status: NonNullable<ComponentProps<typeof UserButton>['footerStatus']>
  ) => (
    <UserButton
      showUserInfo
      footerStatus={status}
      canSwitchWorkspaces={canSwitchWorkspaces}
      dockStatus={showEditorial ? dockStatus : undefined}
      profileHref={profileHref}
      settingsHref={APP_ROUTES.SETTINGS}
    />
  );
  return (
    <>
      <SidebarDock
        userId={userId}
        collapsed={collapsed}
        enabled={showEditorial}
        updateControl={dockUpdateControl}
        release={
          release && userState && isWhatsNewActionComplete(release, userState)
            ? null
            : release
        }
        install={install}
        onStatusChange={publishStatus}
      />
      <div className='relative'>
        <SidebarOPresence
          pageComposer={
            oState.id === 'S3' ? { onFocus: focusPageComposer } : undefined
          }
          composer={
            floatingAvailable
              ? {
                  open: floating.open,
                  controlsId: floating.plateId,
                  attendCount: floating.attendCount,
                  onToggle: origin =>
                    floating.open
                      ? floating.close()
                      : floating.openFrom(origin),
                }
              : undefined
          }
          updating={updating}
          variant={variant}
          href={oHref}
          collapsed={collapsed}
          account={penRail ? renderAccount : undefined}
          inert={oState.sidebarInert}
          player={
            nowPlaying
              ? {
                  title: nowPlaying.title,
                  artist: nowPlaying.artist,
                  isPlaying: nowPlaying.isPlaying,
                  artworkUrl: nowPlaying.artworkUrl,
                  onDismiss: stop,
                  userStartSeq: nowPlaying.userStartSeq,
                  onToggle: () => {
                    if (activeTrackId && trackTitle)
                      void toggleTrack({
                        id: activeTrackId,
                        title: trackTitle,
                      }).catch(() => {});
                  },
                  onExpand: requestFullAudioPlayer,
                }
              : undefined
          }
          update={oUpdate}
          onUpdateDone={clearOUpdate}
        />
        {composerLoaded ? (
          <OFloatingComposer chatHref={oHref} placeholder='Ask Jovie' />
        ) : null}
      </div>
      {!penRail ? (
        <div className='sidebar-identity-footer'>{renderAccount({})}</div>
      ) : null}
    </>
  );
}

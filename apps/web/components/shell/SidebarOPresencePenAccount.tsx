'use client';

import dynamic from 'next/dynamic';
import type { ReactNode, RefObject } from 'react';
import type {
  SidebarFooterAccountStatus,
  SidebarOPlayer,
  SidebarOUpdate,
} from '@/components/shell/SidebarOPresence';
import {
  SIDEBAR_O_PRESENCE_TEST_ID,
  SidebarOPresenceAccountFooter,
} from '@/components/shell/SidebarOPresenceAccountFooter';

const SidebarBottomNowPlaying = dynamic(() =>
  import('./SidebarBottomNowPlaying').then(mod => ({
    default: mod.SidebarBottomNowPlaying,
  }))
);

export interface SidebarOPresencePenAccountProps {
  readonly footerRef: RefObject<HTMLDivElement | null>;
  readonly href: string;
  readonly glyph: ReactNode;
  readonly visiblePlayer: SidebarOPlayer | undefined;
  readonly collapsed: boolean;
  readonly inert: boolean;
  readonly revealed: boolean;
  readonly showUpdate: boolean;
  readonly painted: SidebarOUpdate | null;
  readonly account: (status: SidebarFooterAccountStatus) => ReactNode;
}

export function SidebarOPresencePenAccount({
  footerRef,
  href,
  glyph,
  visiblePlayer,
  collapsed,
  inert,
  revealed,
  showUpdate,
  painted,
  account,
}: SidebarOPresencePenAccountProps) {
  return (
    <div
      data-sidebar-o-presence=''
      data-testid={SIDEBAR_O_PRESENCE_TEST_ID}
      data-updating={revealed ? 'true' : undefined}
      data-shell-audio-surface={visiblePlayer ? 'sidebar-compact' : undefined}
      data-state={visiblePlayer ? (inert ? 'reserved' : 'visible') : undefined}
      aria-hidden={inert || undefined}
      inert={inert || undefined}
    >
      <SidebarOPresenceAccountFooter
        footerRef={footerRef}
        href={href}
        glyph={glyph}
        visiblePlayer={
          visiblePlayer ? (
            <SidebarBottomNowPlaying
              footer
              track={{
                trackTitle: visiblePlayer.title,
                artistName: visiblePlayer.artist,
                artworkUrl: visiblePlayer.artworkUrl,
              }}
              collapsed={collapsed}
              isPlaying={visiblePlayer.isPlaying}
              onPlay={visiblePlayer.onToggle}
              onExpand={visiblePlayer.onExpand}
              onDismiss={
                visiblePlayer.onDismiss &&
                (() => {
                  const moveFocus = footerRef.current?.contains(
                    document.activeElement
                  );
                  visiblePlayer.onDismiss?.();
                  if (moveFocus)
                    requestAnimationFrame(() => {
                      footerRef.current
                        ?.querySelector<HTMLElement>(
                          '[data-sidebar-footer-trigger]'
                        )
                        ?.focus();
                    });
                })
              }
            />
          ) : null
        }
        account={account({
          label: revealed
            ? 'Syncing…'
            : showUpdate
              ? painted?.label
              : undefined,
          update: showUpdate && painted ? painted : undefined,
        })}
        statusLabel={
          revealed
            ? 'Syncing'
            : showUpdate && painted
              ? `Updated: ${painted.label}`
              : ''
        }
      />
    </div>
  );
}

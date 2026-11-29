'use client';

import { Button } from '@jovie/ui';
import type { OStrokeProps } from '@jovie/ui/brand/OStroke';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import {
  claimGesture,
  isEditableFocused,
  prefersReducedMotion,
} from '@/components/organisms/o-presence/floating-composer';
import { APP_ROUTES } from '@/constants/routes';
import type { BrandVariant } from '@/lib/brand/tokens';
import { cn } from '@/lib/utils';
import { SidebarBottomNowPlaying } from './SidebarBottomNowPlaying';
import './SidebarOPresence.css';

// The stroke engine and the flip load only when a track is loaded, so idle shells never pay
// for it. Until it arrives the button shows today's glyph, which is the same
// circle (OStroke's rest pose matches it), so nothing shifts or flashes.
const SidebarONowPlayingMark = dynamic(
  () =>
    import('./SidebarONowPlayingMark').then(mod => ({
      default: mod.SidebarONowPlayingMark,
    })),
  {
    loading: () => (
      <BrandLogo
        size='chrome'
        tone='auto'
        variant='jovie'
        rounded
        aria-hidden
      />
    ),
  }
);

type OStrokePose = NonNullable<OStrokeProps['pose']>;

export const SIDEBAR_O_PRESENCE_TEST_ID = 'sidebar-o-presence';
export const SIDEBAR_O_STATUS_TEST_ID = 'sidebar-o-status';
/** A check that ends sooner than this never shows. */
export const SIDEBAR_O_UPDATING_DELAY_MS = 400;
/** Once revealed, the status stays at least this long so it never flickers. */
export const SIDEBAR_O_UPDATING_MIN_MS = 600;
/** A real update waits this long before it shows, so a burst reads as one. */
export const SIDEBAR_O_UPDATE_REVEAL_MS = SIDEBAR_O_UPDATING_DELAY_MS;
/** An update stays at least this long before a newer one replaces it. */
export const SIDEBAR_O_UPDATE_MIN_MS = SIDEBAR_O_UPDATING_MIN_MS;
/** An update holds this long after it shows, then fades. */
export const SIDEBAR_O_SYNCED_HOLD_MS = 2400;

/** Settle takes 50 ms + 420 ms + 350 ms; this clears it if no keyframe ends. */
export const SIDEBAR_O_SETTLE_CAP_MS = 1000;

export interface SidebarOUpdate {
  readonly id: number;
  readonly label: string;
  readonly href?: string | undefined;
}

/** The O as the mini player: set while a track is loaded. */
export interface SidebarOPlayer {
  readonly title: string;
  readonly artist?: string | null;
  readonly isPlaying: boolean;
  /** Cover art for the now-playing flip; absent means no flip. */
  readonly artworkUrl?: string | null;
  /** Bumps once per user-started track (never on auto-advance). */
  readonly userStartSeq?: number;
  readonly onToggle: () => void;
  readonly onExpand: () => void;
  readonly onDismiss?: () => void;
}

export interface SidebarFooterAccountStatus {
  readonly label?: string;
  readonly update?: SidebarOUpdate;
  readonly restoring?: boolean;
}

/**
 * The O as the floating composer's control (S4). On routes with no page
 * composer the O is a button: it opens the composer, and closes it again.
 */
export interface SidebarOComposer {
  readonly open: boolean;
  /** DOM id of the composer plate, for `aria-controls`. */
  readonly controlsId: string;
  /** Bumps when a pointer open earned the Attend lean. */
  readonly attendCount: number;
  readonly onToggle: (origin: 'pointer' | 'keyboard') => void;
}

/**
 * The O leads the page composer (S3), so the sidebar keeps only a faint static
 * ring. It is a button: it moves focus into that composer.
 */
export interface SidebarOPageComposer {
  readonly onFocus: () => void;
}

export interface SidebarOPresenceProps {
  readonly account?: (status: SidebarFooterAccountStatus) => ReactNode;
  readonly collapsed?: boolean;
  /** The page composer holds the O: the sidebar shows its ring instead. */
  readonly pageComposer?: SidebarOPageComposer;
  /** Set on routes with no page composer: the O opens the floating one. */
  readonly composer?: SidebarOComposer;
  /** While audio is loaded the O is the play/pause button, title beside it. */
  readonly player?: SidebarOPlayer;
  /** Another surface (the full player) is the transport: present but inert. */
  readonly inert?: boolean;
  /** True only while the desktop updater is checking or downloading. */
  readonly updating?: boolean;
  /** Main chat page; the O navigates here. No panel, no popover. */
  readonly href?: string;
  readonly variant?: BrandVariant;
  /** A real change that landed (from `useOUpdates`). Shown as a link. */
  readonly update?: SidebarOUpdate | null;
  /** Called once the update has faded, so the next change starts clean. */
  readonly onUpdateDone?: () => void;
}

/**
 * The O: Ovie's presence, docked at the bottom edge of the sidebar. One
 * wrapper owns position so a later slice can morph it into a composer in
 * place. The status slot beside it is always laid out and changes by opacity
 * and transform only, so revealing it never shifts anything.
 */
export function SidebarOPresence({
  pageComposer,
  composer,
  player,
  account,
  collapsed = false,
  inert = false,
  updating = false,
  href = APP_ROUTES.CHAT,
  variant = 'jovie',
  update = null,
  onUpdateDone,
}: SidebarOPresenceProps) {
  const [revealed, setRevealed] = useState(false);
  const revealedAt = useRef(0);
  const { painted, visible: updateVisible } = useUpdateReveal(
    update,
    onUpdateDone
  );
  const showUpdate = updateVisible && !revealed;
  const slotVisible = revealed || showUpdate;

  useEffect(() => {
    if (updating) {
      if (revealed) return;
      const timer = setTimeout(() => {
        revealedAt.current = Date.now();
        setRevealed(true);
      }, SIDEBAR_O_UPDATING_DELAY_MS);
      return () => clearTimeout(timer);
    }
    if (!revealed) return;
    const remaining = Math.max(
      0,
      SIDEBAR_O_UPDATING_MIN_MS - (Date.now() - revealedAt.current)
    );
    const timer = setTimeout(() => setRevealed(false), remaining);
    return () => clearTimeout(timer);
  }, [updating, revealed]);

  const buttonClass = cn(
    'relative flex size-7 shrink-0 items-center justify-center rounded-full outline-none',
    'text-primary-token transition-colors duration-fast ease-interactive',
    'hover:bg-sidebar-accent focus-visible:bg-sidebar-accent',
    revealed && 'ring-1 ring-primary/50'
  );
  // Rest pose stays today's glyph. Only a loaded track swaps in the stroke,
  // which opens as the circle and morphs to its play or pause pose.
  const pose: OStrokePose =
    account || !player || inert ? 'circle' : playPose(player);
  const [drawnPose, setDrawnPose] = useState<OStrokePose>('circle');
  useEffect(() => setDrawnPose(pose), [pose]);
  // Attend: a 6 degree lean, rotate only, for one pointer open of the composer.
  const attendCount = composer?.attendCount ?? 0;
  const [attending, setAttending] = useState(false);
  const seenAttend = useRef(attendCount);
  useEffect(() => {
    if (attendCount === seenAttend.current) return;
    seenAttend.current = attendCount;
    setAttending(true);
  }, [attendCount]);
  // Settle: a 2 degree counter-turn and overshoot, once, when a real update
  // lands. It spends the shared gesture budget and never plays while the O is
  // a player, mid-move (inert), under a typing caret, or under reduced motion.
  const [settling, setSettling] = useState(false);
  const settledId = useRef<number | undefined>(undefined);
  const paintedId = painted?.id;
  useEffect(() => {
    if (!showUpdate || paintedId === undefined) return;
    if (settledId.current === paintedId) return;
    settledId.current = paintedId;
    if (player || inert) return;
    if (
      claimGesture({
        kind: 'settle',
        origin: 'event',
        now: Date.now(),
        editableFocused: isEditableFocused(),
        reducedMotion: prefersReducedMotion(),
      })
    )
      setSettling(true);
  }, [showUpdate, paintedId, player, inert]);
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), SIDEBAR_O_SETTLE_CAP_MS);
    return () => clearTimeout(timer);
  }, [settling]);
  const glyph = (
    <span
      data-o-glyph=''
      data-attending={attending ? 'true' : undefined}
      data-settling={settling ? 'true' : undefined}
      onAnimationEnd={event => {
        if (event.target !== event.currentTarget) return;
        if (event.animationName === 'sidebar-o-settle-out') setSettling(false);
        else setAttending(false);
      }}
      className='sidebar-o-glyph flex items-center justify-center'
    >
      <BrandLogo
        size='chrome'
        tone='auto'
        variant={variant}
        rounded
        aria-hidden
      />
    </span>
  );
  // The last user start this O already answered. Seeded from the current
  // value so a remount mid-session never replays a flip.
  const handledSeqRef = useRef(player?.userStartSeq ?? 0);

  const footerRef = useRef<HTMLDivElement>(null);
  const visiblePlayer = account && !inert ? player : undefined;
  const [hasPaintedPlayback, setHasPaintedPlayback] = useState(false);
  useEffect(() => {
    if (visiblePlayer) setHasPaintedPlayback(true);
  }, [visiblePlayer]);

  if (account) {
    return (
      <div
        ref={footerRef}
        data-sidebar-o-presence=''
        data-testid={SIDEBAR_O_PRESENCE_TEST_ID}
        data-shell-audio-surface={visiblePlayer ? 'sidebar-compact' : undefined}
        data-sidebar-footer-row=''
        className='sidebar-identity-footer'
      >
        {visiblePlayer ? (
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
        ) : (
          account({
            label: revealed
              ? 'Syncing…'
              : showUpdate
                ? painted?.label
                : undefined,
            update: showUpdate && painted ? painted : undefined,
            restoring: hasPaintedPlayback,
          })
        )}
        <span role='status' className='sr-only'>
          {revealed
            ? 'Syncing'
            : showUpdate && painted
              ? `Updated: ${painted.label}`
              : ''}
        </span>
      </div>
    );
  }

  return (
    <div
      data-sidebar-o-presence=''
      data-testid={SIDEBAR_O_PRESENCE_TEST_ID}
      data-updating={revealed ? 'true' : undefined}
      data-shell-audio-surface={player ? 'sidebar-compact' : undefined}
      data-state={player ? (inert ? 'reserved' : 'visible') : undefined}
      aria-hidden={inert || undefined}
      inert={inert || undefined}
      className='flex h-8 shrink-0 items-center gap-2 px-(--app-shell-sidebar-inset) py-1'
    >
      {player ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={`${player.isPlaying ? 'Pause' : 'Play'} ${player.title}`}
          data-sidebar-o-button=''
          data-o-handoff-anchor='mini'
          onClick={player.onToggle}
          className='shrink-0'
        >
          <SidebarONowPlayingMark
            pose={drawnPose}
            artworkUrl={player.artworkUrl ?? null}
            userStartSeq={player.userStartSeq ?? 0}
            sidebarActive={!inert}
            handledSeqRef={handledSeqRef}
          />
        </Button>
      ) : pageComposer ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Focus Composer'
          data-sidebar-o-button=''
          onClick={pageComposer.onFocus}
          className='shrink-0'
        >
          <span
            aria-hidden='true'
            data-o-ring=''
            className='sidebar-o-ring size-5 rounded-full ring-1 ring-sidebar-muted/40'
          />
        </Button>
      ) : composer ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={composer.open ? 'Close Composer' : 'Open Composer'}
          aria-expanded={composer.open}
          aria-controls={composer.controlsId}
          data-sidebar-o-button=''
          onClick={event =>
            composer.onToggle(event.detail > 0 ? 'pointer' : 'keyboard')
          }
          onKeyDown={event => {
            if (event.key === 'Escape' && composer.open)
              composer.onToggle('keyboard');
          }}
          className='shrink-0'
        >
          {glyph}
        </Button>
      ) : (
        <Link
          href={href}
          prefetch={false}
          aria-label='Open Chat'
          data-sidebar-o-button=''
          className={buttonClass}
        >
          {glyph}
        </Link>
      )}
      {player ? (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          data-audio-expand-player='true'
          onClick={player.onExpand}
          className='min-w-0 flex-1 justify-start'
        >
          <span
            key={player.title}
            className='sidebar-o-title truncate text-2xs text-sidebar-muted'
          >
            {player.artist
              ? `${player.title} · ${player.artist}`
              : player.title}
          </span>
          <span className='sr-only'>Show Player</span>
        </Button>
      ) : (
        <span
          data-testid={SIDEBAR_O_STATUS_TEST_ID}
          data-state={slotVisible ? 'visible' : 'hidden'}
          className='sidebar-o-status flex h-4 min-w-0 flex-1 items-center gap-1.5 truncate text-2xs text-sidebar-muted'
        >
          {/* Both labels stay painted while fading so the slot never reflows. */}
          <span
            aria-hidden='true'
            hidden={!revealed}
            className='flex items-center gap-1.5'
          >
            <span className='size-1 shrink-0 rounded-full bg-primary' />
            <span className='truncate'>Updating</span>
          </span>
          <Link
            href={painted?.href ?? href}
            prefetch={false}
            data-sidebar-o-update=''
            hidden={revealed}
            tabIndex={showUpdate ? undefined : -1}
            aria-hidden={showUpdate ? undefined : true}
            className='flex min-w-0 items-center gap-1.5 truncate rounded-sm text-sidebar-muted outline-none hover:text-primary-token focus-visible:text-primary-token focus-visible:underline'
          >
            <span className='size-1 shrink-0 rounded-full bg-primary' />
            <span className='truncate'>{painted?.label ?? ''}</span>
          </Link>
          <span role='status' aria-live='polite' className='sr-only'>
            {revealed
              ? 'Updating'
              : showUpdate && painted
                ? `Updated: ${painted.label}`
                : ''}
          </span>
        </span>
      )}
    </div>
  );
}

function playPose(player: SidebarOPlayer): OStrokePose {
  return player.isPlaying ? 'pause' : 'triangle';
}

/**
 * Reveal a real update: wait the reveal delay, show, hold, then fade. A newer
 * update replaces the text once the current one has shown its minimum, and
 * restarts the hold. The text it paints survives the fade.
 */
function useUpdateReveal(
  update: SidebarOUpdate | null,
  onDone: (() => void) | undefined
) {
  const [painted, setPainted] = useState<SidebarOUpdate | null>(null);
  const [visible, setVisible] = useState(false);
  const shownAt = useRef(0);
  const done = useRef(onDone);
  const latest = useRef(update);
  const visibleRef = useRef(false);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    done.current = onDone;
    latest.current = update;
    visibleRef.current = visible;
  });
  const id = update?.id;

  useEffect(() => {
    const next = latest.current;
    if (id === undefined || !next) return;
    const delay = visibleRef.current
      ? Math.max(0, SIDEBAR_O_UPDATE_MIN_MS - (Date.now() - shownAt.current))
      : SIDEBAR_O_UPDATE_REVEAL_MS;
    const show = setTimeout(() => {
      shownAt.current = Date.now();
      setPainted(next);
      setVisible(true);
      // Each paint restarts the hold; the hold outlives a cleared update so
      // a shown line always fades instead of sticking.
      if (hold.current) clearTimeout(hold.current);
      hold.current = setTimeout(() => {
        hold.current = undefined;
        setVisible(false);
        done.current?.();
      }, SIDEBAR_O_SYNCED_HOLD_MS);
    }, delay);
    return () => clearTimeout(show);
  }, [id]);

  useEffect(
    () => () => {
      if (hold.current) clearTimeout(hold.current);
    },
    []
  );

  return { painted, visible };
}

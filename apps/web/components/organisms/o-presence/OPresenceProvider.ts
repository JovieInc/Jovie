'use client';

import { usePathname } from 'next/navigation';
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
} from 'react';
import {
  useAudioChromeSnapshot,
  useMediaCanvasTransport,
} from '../audio-chrome-state';
import {
  selectNowPlaying,
  useTrackAudioSnapshot,
} from '../release-sidebar/useTrackAudioSnapshot';
import { claimAttend, hasPageComposerRoute } from './floating-composer';
import {
  IDLE_O_INPUTS,
  type OState,
  type OStateInputs,
  resolveOState,
} from './o-state';

export interface ONowPlaying {
  readonly title: string;
  readonly artist: string | null;
  readonly isPlaying: boolean;
  readonly artworkUrl: string | null;
  readonly userStartSeq: number;
}

/** The floating composer (S4): input only, on routes with no page composer. */
export interface OFloatingComposer {
  /** False on routes that mount a page composer: never two at once. */
  readonly available: boolean;
  readonly open: boolean;
  /** A draft is typed. Playback starting never discards or moves it. */
  readonly hasDraft: boolean;
  /** Bumps on each pointer open that earned the Attend lean. */
  readonly attendCount: number;
  /** DOM id of the plate, for `aria-controls`. */
  readonly plateId: string;
  readonly openFrom: (origin: 'pointer' | 'keyboard') => void;
  readonly close: () => void;
}

export interface OPresenceValue {
  readonly state: OState;
  /** Set while a track is loaded; the sidebar O reads its label from here. */
  readonly nowPlaying: ONowPlaying | null;
  readonly floating: OFloatingComposer;
}

const NO_FLOATING: OFloatingComposer = {
  available: false,
  open: false,
  hasDraft: false,
  attendCount: 0,
  plateId: '',
  openFrom: () => {},
  close: () => {},
};

const IDLE: OPresenceValue = {
  state: resolveOState(IDLE_O_INPUTS),
  nowPlaying: null,
  floating: NO_FLOATING,
};

const OPresenceContext = createContext<OPresenceValue | null>(null);
type DraftValue = readonly [string, (next: string) => void];
// The draft has its own context so a keystroke re-renders only the composer.
const OFloatingDraftContext = createContext<DraftValue>(['', () => {}]);

/**
 * Gathers the shell's facts once and resolves the O's state. It reads playback
 * through the narrow snapshot (never `currentTime`), so progress ticks do not
 * re-render it. Slices 5 to 7 add their inputs here.
 */
export function OPresenceProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const track = useTrackAudioSnapshot(selectNowPlaying);
  const chrome = useAudioChromeSnapshot();
  const canvas = useMediaCanvasTransport();

  const audioActive = Boolean(track.activeTrackId && track.trackTitle);
  const fullPlayerOpen =
    chrome.fullPlayerVisible && chrome.activeTrackId === track.activeTrackId;
  const hasCanvas = canvas !== null;

  const pathname = usePathname();
  const pageComposer = hasPageComposerRoute(pathname);
  const plateId = useId();
  const [requested, setRequested] = useState(false);
  const [attendCount, setAttendCount] = useState(0);
  const [draft, setDraft] = useState('');
  const open = requested && !pageComposer;
  const hasDraft = draft.length > 0;

  // Arriving on a page composer closes the floating one for good: the page's
  // composer takes over, and the O returns to the sidebar ring.
  useEffect(() => {
    if (pageComposer) setRequested(false);
  }, [pageComposer]);

  const openFrom = useCallback(
    (origin: 'pointer' | 'keyboard') => {
      if (pageComposer) return;
      setRequested(true);
      const active = document.activeElement;
      const now = Date.now();
      if (
        claimAttend({
          origin,
          now,
          editableFocused:
            active instanceof HTMLElement &&
            (active.isContentEditable ||
              active instanceof HTMLTextAreaElement ||
              active instanceof HTMLInputElement),
        })
      ) {
        setAttendCount(count => count + 1);
      }
    },
    [pageComposer]
  );
  const close = useCallback(() => setRequested(false), []);
  const draftValue = useMemo<DraftValue>(() => [draft, setDraft], [draft]);

  const value = useMemo<OPresenceValue>(() => {
    const inputs: OStateInputs = {
      ...IDLE_O_INPUTS,
      canvasTransport: hasCanvas,
      fullPlayerOpen,
      audioActive,
      isPlaying: track.isPlaying,
      floatingComposerOpen: open,
    };
    return {
      floating: {
        available: !pageComposer,
        open,
        hasDraft,
        attendCount,
        plateId,
        openFrom,
        close,
      },
      state: resolveOState(inputs),
      nowPlaying:
        audioActive && track.trackTitle
          ? {
              title: track.trackTitle,
              artist: track.artistName,
              isPlaying: track.isPlaying,
              artworkUrl: track.artworkUrl,
              userStartSeq: track.userStartSeq,
            }
          : null,
    };
  }, [
    hasCanvas,
    fullPlayerOpen,
    audioActive,
    track.isPlaying,
    track.trackTitle,
    track.artistName,
    open,
    pageComposer,
    hasDraft,
    attendCount,
    plateId,
    openFrom,
    close,
    track.artworkUrl,
    track.userStartSeq,
  ]);

  return createElement(
    OPresenceContext.Provider,
    { value },
    createElement(
      OFloatingDraftContext.Provider,
      { value: draftValue },
      children
    )
  );
}

/** The floating composer's draft: lives here so it outlives open and close. */
export function useOFloatingDraft(): DraftValue {
  return useContext(OFloatingDraftContext);
}

export function useOPresence(): OPresenceValue {
  return useContext(OPresenceContext) ?? IDLE;
}

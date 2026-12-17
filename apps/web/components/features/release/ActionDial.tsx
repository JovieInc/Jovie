'use client';

import type {
  KeyboardEvent,
  ReactNode,
  PointerEvent as ReactPointerEvent,
} from 'react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useHapticFeedback } from '@/hooks/useHapticFeedback';
import {
  ActionDialIconTrack,
  ActionDialPickerHighlight,
  ActionDialRows,
  ActionDialSelectionCue,
  actionDialStreamIcon,
} from '@/lib/dial/action-dial-chrome';
import { DialEngine, type DialState } from '@/lib/dial/dial-engine';
import {
  DIAL_HINT_SEEN_KEY,
  type DialGesture,
  dialBrowserScheduler,
  isWheelNotch,
  MIN_HAPTIC_GAP_MS,
  MIN_PULSE_GAP_MS,
  NO_HAPTIC,
  normalizeWheel,
  PAGE_STEP,
  ROW_STEP_PX,
  readHintSeen,
  rowIsTappable,
  rowLayout,
  TAP_SLOP_PX,
  TYPEAHEAD_RESET_MS,
  WINDOW_RADIUS,
  writeHintSeen,
} from '@/lib/dial/dial-layout';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';
import { cn } from '@/lib/utils';
import { SmartLinkProviderButton } from './SmartLinkProviderButton';

export { DIAL_HINT_SEEN_KEY };

export interface ActionDialOption {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly href?: string;
}

interface ActionDialProps {
  readonly options: readonly ActionDialOption[];
  readonly selectedId: string;
  readonly onSelect: (id: string) => void;
  readonly actionLabel: string;
  readonly groupLabel: string;
  readonly onActivate?: (id: string) => void;
  /** Cookie / prior choice id; quiet "Remembered" when it matches the center. */
  readonly preferredId?: string | null;
  readonly hint?: string | null;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly layout?: 'docked' | 'picker';
  /** Public release reel bound to Pen master z5Ykm. */
  readonly releaseReel?: boolean;
}

export function ActionDial({
  options,
  selectedId,
  onSelect,
  actionLabel,
  groupLabel,
  onActivate,
  preferredId = null,
  hint = 'Swipe to switch.',
  className,
  disabled = false,
  layout = 'docked',
  releaseReel = false,
}: Readonly<ActionDialProps>) {
  const count = options.length;
  const picker = layout === 'picker';
  const selectedIndex = Math.max(
    0,
    options.findIndex(option => option.id === selectedId)
  );
  const uid = useId();
  const reducedMotion = useReducedMotion();
  const { selection: selectionHaptic } = useHapticFeedback();

  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const [restIndex, setRestIndex] = useState(selectedIndex);
  const [showHint, setShowHint] = useState(false);
  const hintId = `${uid}-hint`;
  const labelId = `${uid}-label`;
  const hintGlyphRef = useRef<HTMLSpanElement | null>(null);
  const usedRef = useRef(false);

  const rootRef = useRef<HTMLFieldSetElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);
  const actionRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DialEngine | null>(null);
  const rowRefs = useRef(new Map<number, HTMLElement>());
  const iconRefs = useRef(new Map<number, HTMLElement>());
  const tappableRef = useRef(new WeakMap<HTMLElement, boolean>());
  const positionRef = useRef(selectedIndex);
  const gestureRef = useRef<DialGesture | null>(null);
  const suppressClickRef = useRef(false);
  const suppressHapticRef = useRef<symbol | null>(null);
  const lastHapticRef = useRef(0);
  const lastPulseRef = useRef(0);
  const activeIndexRef = useRef(selectedIndex);
  const typeaheadRef = useRef({ text: '', at: 0 });

  const live = useRef({ options, selectedId, onSelect, selectionHaptic });
  useLayoutEffect(() => {
    live.current = { options, selectedId, onSelect, selectionHaptic };
  });

  const markUsed = useCallback(() => {
    if (usedRef.current) return;
    usedRef.current = true;
    setShowHint(false);
    if (!picker) writeHintSeen();
  }, [picker]);

  useEffect(() => {
    if (picker || count < 2 || readHintSeen()) {
      usedRef.current = true;
      return;
    }
    setShowHint(true);
    const glyph = hintGlyphRef.current;
    const calm = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (glyph && !calm && typeof glyph.animate === 'function') {
      glyph.animate(
        [
          { transform: 'translate3d(0,0,0)' },
          { transform: 'translate3d(0,-4px,0)', offset: 0.35 },
          { transform: 'translate3d(0,3px,0)', offset: 0.7 },
          { transform: 'translate3d(0,0,0)' },
        ],
        { duration: 1100, easing: 'ease-in-out', delay: 600 }
      );
    }
  }, [count, picker]);

  const paint = useCallback(
    (position: number, state: DialState) => {
      positionRef.current = position;
      const root = rootRef.current;
      if (root) {
        root.dataset.position = String(Number(position.toFixed(3)));
        root.dataset.state = state;
      }
      for (const [index, row] of rowRefs.current) {
        const distance = index - position;
        const layout = rowLayout(distance, !picker, releaseReel);
        row.style.transform = `translate3d(0, ${layout.y}px, 0) scale(${layout.scale})`;
        row.style.opacity = String(layout.opacity);
        const tappable = rowIsTappable(distance);
        if (tappableRef.current.get(row) !== tappable) {
          tappableRef.current.set(row, tappable);
          row.style.pointerEvents = tappable ? 'auto' : 'none';
        }
      }
      for (const [index, icon] of iconRefs.current) {
        const distance = index - position;
        icon.style.transform = `translate3d(0, ${distance * 100}%, 0)`;
        icon.style.opacity = String(Math.max(0, 1 - Math.abs(distance)));
      }
    },
    [picker, releaseReel]
  );

  const pulse = useCallback(() => {
    const action = actionRef.current;
    const now = performance.now();
    if (
      !action ||
      typeof action.animate !== 'function' ||
      now - lastPulseRef.current < MIN_PULSE_GAP_MS
    ) {
      return;
    }
    lastPulseRef.current = now;
    action.animate(
      [
        { transform: 'scale(0.978)', opacity: 0.92 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 160, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, []);

  useLayoutEffect(() => {
    if (count < 2) return;
    const engine = new DialEngine({
      count,
      position: positionRef.current,
      reducedMotion,
      scheduler: dialBrowserScheduler,
      onFrame: paint,
      onIndexChange: index => {
        activeIndexRef.current = index;
        setActiveIndex(index);
        if (suppressHapticRef.current === NO_HAPTIC) return;
        const now = performance.now();
        if (now - lastHapticRef.current >= MIN_HAPTIC_GAP_MS) {
          lastHapticRef.current = now;
          live.current.selectionHaptic();
        }
        if (
          !picker &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ) {
          pulse();
        }
      },
      onRest: index => {
        setRestIndex(index);
        const option = live.current.options[index];
        if (option && option.id !== live.current.selectedId) {
          live.current.onSelect(option.id);
        }
      },
    });
    engineRef.current = engine;
    paint(positionRef.current, 'idle');
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [count, reducedMotion, paint, pulse, picker]);

  useLayoutEffect(() => {
    paint(positionRef.current, engineRef.current?.currentState ?? 'idle');
  }, [activeIndex, paint]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || engine.currentState !== 'idle') return;
    if (engine.index === selectedIndex) return;
    suppressHapticRef.current = NO_HAPTIC;
    engine.jumpTo(selectedIndex);
    suppressHapticRef.current = null;
    activeIndexRef.current = selectedIndex;
    setActiveIndex(selectedIndex);
    setRestIndex(selectedIndex);
  }, [selectedIndex]);

  // Non-passive so the wheel can claim the scroll, only while the dial can move.
  useEffect(() => {
    const root: HTMLElement | null = (picker ? listboxRef : rootRef).current;
    if (!root || count < 2) return;
    const onWheel = (event: WheelEvent) => {
      const engine = engineRef.current;
      if (!engine || event.ctrlKey) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const delta = normalizeWheel(event);
      if (delta === 0) return;
      const position = engine.currentPosition;
      const atStart = position <= 0 && delta < 0;
      const atEnd = position >= count - 1 && delta > 0;
      if ((atStart || atEnd) && engine.currentState === 'idle') return;
      event.preventDefault();
      markUsed();
      if (isWheelNotch(event)) {
        engine.moveTo(engine.targetIndex + Math.sign(delta));
      } else {
        engine.wheel(delta / ROW_STEP_PX, event.timeStamp);
      }
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [count, markUsed, picker]);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    const engine = engineRef.current;
    if (!engine || gestureRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const caught = engine.currentState === 'release';
    suppressClickRef.current = false;
    gestureRef.current = {
      id: event.pointerId,
      startY: event.clientY,
      moved: false,
      caught,
    };
    engine.grab(event.timeStamp);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    const engine = engineRef.current;
    if (!gesture || !engine || gesture.id !== event.pointerId) return;
    const travel = event.clientY - gesture.startY;
    if (!gesture.moved) {
      if (Math.abs(travel) <= TAP_SLOP_PX) return;
      gesture.moved = true;
      markUsed();
      // Capture only once it is a drag so a tap still reaches the link or row.
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    engine.drag(-travel / ROW_STEP_PX, event.timeStamp);
  };

  const endGesture = (
    event: ReactPointerEvent<HTMLElement>,
    canceled: boolean
  ) => {
    const gesture = gestureRef.current;
    const engine = engineRef.current;
    if (!gesture || !engine || gesture.id !== event.pointerId) return;
    gestureRef.current = null;
    if (gesture.moved || gesture.caught) {
      // A drag, or a touch that only stopped momentum, must not also activate.
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
    if (canceled) engine.cancel(event.timeStamp);
    else engine.release(event.timeStamp);
  };

  const gestureHandlers = {
    onPointerDown,
    onPointerMove,
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) =>
      endGesture(event, false),
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) =>
      endGesture(event, true),
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const engine = engineRef.current;
    if (!engine || event.altKey || event.ctrlKey || event.metaKey) return;
    const move = (index: number) =>
      engine.moveTo(index, event.timeStamp, picker);
    switch (event.key) {
      case 'ArrowDown':
        move(engine.targetIndex + 1);
        break;
      case 'ArrowUp':
        move(engine.targetIndex - 1);
        break;
      case 'PageDown':
        move(engine.targetIndex + PAGE_STEP);
        break;
      case 'PageUp':
        move(engine.targetIndex - PAGE_STEP);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(count - 1);
        break;
      default: {
        if (event.key.length !== 1 || event.key === ' ') return;
        const now = event.timeStamp;
        const buffer = typeaheadRef.current;
        buffer.text =
          now - buffer.at > TYPEAHEAD_RESET_MS
            ? event.key.toLowerCase()
            : buffer.text + event.key.toLowerCase();
        buffer.at = now;
        const from = engine.targetIndex + (buffer.text.length === 1 ? 1 : 0);
        for (let step = 0; step < count; step++) {
          const index = (from + step) % count;
          if (options[index]?.label.toLowerCase().startsWith(buffer.text)) {
            markUsed();
            move(index);
            break;
          }
        }
        return;
      }
    }
    markUsed();
    event.preventDefault();
  };

  const active = options[activeIndex] ?? options[0];
  const first = Math.max(0, activeIndex - WINDOW_RADIUS);
  const last = Math.min(count - 1, activeIndex + WINDOW_RADIUS);
  const windowed = useMemo(
    () =>
      options
        .slice(first, last + 1)
        .map((option, i) => [first + i, option] as const),
    [options, first, last]
  );

  if (!active) return null;

  const settled = options[restIndex] ?? active;
  const isPreferred = Boolean(preferredId && active.id === preferredId);
  const settledPreferred = Boolean(preferredId && settled.id === preferredId);
  const actionIcon = actionDialStreamIcon(
    count,
    active,
    <ActionDialIconTrack
      windowed={windowed}
      activeIndex={activeIndex}
      position={activeIndex}
      iconRefs={iconRefs}
    />
  );

  const handleActivate = () => {
    const chosen = picker
      ? active
      : (options[activeIndexRef.current] ?? active);
    onActivate?.(chosen.id);
  };

  const pick = (index: number, keyboardTime?: number) => {
    if (keyboardTime !== undefined) {
      engineRef.current?.moveTo(index, keyboardTime, picker);
      return;
    }
    if (suppressClickRef.current) return;
    markUsed();
    engineRef.current?.moveTo(index);
    listboxRef.current?.focus({ preventScroll: true });
  };

  const action = (
    <div
      ref={actionRef}
      className={cn(
        !picker && 'absolute inset-x-3 z-10',
        !picker &&
          (releaseReel
            ? 'top-1/2 -translate-y-1/2'
            : count === 1
              ? 'top-3'
              : 'top-20')
      )}
    >
      <SmartLinkProviderButton
        label={actionLabel}
        icon={actionIcon}
        href={active.href}
        providerKey={active.id}
        primary
        disabled={disabled}
        ariaLabel={`${actionLabel} with ${active.label}`}
        className={cn(
          'w-full gap-3 tracking-tight [&_svg]:h-7 [&_svg]:w-7',
          releaseReel && 'min-h-11 gap-2 [&>span]:font-normal [&_svg]:size-6',
          picker &&
            'focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-btn-primary-foreground'
        )}
        onClick={event => {
          if (!picker && suppressClickRef.current) {
            event.preventDefault();
            return;
          }
          handleActivate();
        }}
      />
    </div>
  );

  return (
    <fieldset
      ref={rootRef}
      className={cn(
        'm-0 w-full select-none border-0 p-0',
        picker ? 'grid min-w-0 gap-2' : 'touch-none',
        className
      )}
      {...(!picker ? gestureHandlers : undefined)}
      data-testid='action-dial'
      data-action-dial-layout={layout}
      data-position={selectedIndex}
      data-state='idle'
      data-preferred={isPreferred ? 'true' : 'false'}
    >
      <legend className='sr-only'>{groupLabel}</legend>
      {picker ? action : null}
      <div
        className={cn(
          !picker && 'relative overflow-hidden',
          !picker && (count === 1 ? 'h-19 min-h-19' : 'h-53 min-h-53'),
          picker && count === 1 && 'hidden'
        )}
      >
        {picker && count > 1 ? (
          <p
            id={labelId}
            className='mb-1 px-3 text-xs font-medium text-secondary-token'
          >
            {groupLabel}
          </p>
        ) : null}
        {count > 1 ? (
          <div
            ref={listboxRef}
            role='listbox'
            tabIndex={0}
            aria-label={picker ? undefined : groupLabel}
            aria-labelledby={picker ? labelId : undefined}
            aria-orientation='vertical'
            aria-activedescendant={`${uid}-${activeIndex}`}
            aria-describedby={hintId}
            onKeyDown={handleKeyDown}
            {...(picker ? gestureHandlers : undefined)}
            className={cn(
              'rounded-3xl',
              picker
                ? 'relative h-40 touch-none overflow-hidden bg-surface-1 ring-1 ring-inset ring-on-media/15 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-focus'
                : 'absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-focus'
            )}
            data-testid='action-dial-listbox'
          >
            {picker ? <ActionDialPickerHighlight /> : null}
            <ActionDialRows
              windowed={windowed}
              activeIndex={activeIndex}
              count={count}
              uid={uid}
              preferredId={preferredId}
              picker={picker}
              releaseReel={releaseReel}
              rowRefs={rowRefs}
              onPick={pick}
            />
          </div>
        ) : null}
        {picker ? null : action}
      </div>
      {count > 1 ? (
        <p id={hintId} className='sr-only'>
          {picker ? 'Use the Up and Down arrow keys to change services.' : hint}
        </p>
      ) : null}
      {picker ? null : (
        <>
          <ActionDialSelectionCue
            label={active.label}
            isPreferred={isPreferred}
            showHint={showHint}
            hintGlyphRef={hintGlyphRef}
            multi={count > 1}
            hintId={hintId}
            hint={hint}
            showCaption={!releaseReel}
          />
          <p className='sr-only' role='status' aria-live='polite'>
            {settled.label} selected
            {settledPreferred ? ', remembered' : ''}
          </p>
        </>
      )}
    </fieldset>
  );
}

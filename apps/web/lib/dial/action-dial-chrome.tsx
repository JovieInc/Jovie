import { ChevronsUpDown } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import {
  DIAL_ICON_OPTICAL_CLASS,
  DIAL_ICON_PINNED_CLASS,
  DIAL_LABEL_CLASS,
  ROW_ORIGIN_TOP_PX,
  rowIsTappable,
  rowLayout,
} from '@/lib/dial/dial-layout';
import { cn } from '@/lib/utils';

export interface DialChromeOption {
  readonly id: string;
  readonly icon?: ReactNode;
}

interface DialRowOption extends DialChromeOption {
  readonly label: string;
  readonly rowIcon?: ReactNode;
}

/** Signed items from `position` to row `index`; a wheel measures the short way round. */
export type DialDistance = (index: number, position: number) => number;

const linearDistance: DialDistance = (index, position) => index - position;

/** An icon a full slot from the centre is invisible, so only the neighbours it can roll to are mounted. */
const ICON_NEIGHBOURS = 1;

/** Shared action chrome; the public release uses the Pen-centered reel. */
export function actionDialPrimaryChrome(
  count: number,
  picker: boolean,
  releaseReel: boolean
) {
  return {
    position: cn(
      !picker && 'absolute inset-x-3 z-10',
      !picker &&
        (releaseReel
          ? 'top-1/2 -translate-y-1/2'
          : count === 1
            ? 'top-3'
            : 'top-20')
    ),
    button: cn(
      'w-full gap-3 tracking-tight [&_svg]:h-7 [&_svg]:w-7',
      releaseReel &&
        'relative min-h-11 gap-2 px-14 [&>span]:font-normal [&_svg]:size-6',
      picker &&
        'focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-btn-primary-foreground'
    ),
  };
}

/**
 * Release reel action logo: pinned to the action's left inset so the label
 * stays on the centre line whatever service is chosen.
 */
export function actionDialReelIcon(
  releaseReel: boolean,
  icon: ReactNode
): ReactNode {
  if (!releaseReel) return icon;
  return (
    <span
      className='pointer-events-none absolute inset-y-0 left-4 flex items-center'
      data-testid='action-dial-reel-logo'
      aria-hidden='true'
    >
      {icon}
    </span>
  );
}

/** The release reel names its action "Listen on Spotify"; other dials say "with". */
export function actionDialAriaLabel(
  actionLabel: string,
  label: string,
  releaseReel: boolean
): string {
  return `${actionLabel} ${releaseReel ? 'on' : 'with'} ${label}`;
}

export function ActionDialPickerHighlight() {
  return (
    <>
      <span
        className='pointer-events-none absolute inset-x-0 top-1/2 h-12 -translate-y-1/2 rounded-full bg-interactive-hover ring-1 ring-inset ring-on-media/15'
        aria-hidden='true'
      />
      <ChevronsUpDown
        className='pointer-events-none absolute end-4 top-1/2 size-4 -translate-y-1/2 text-secondary-token'
        aria-hidden='true'
      />
    </>
  );
}

export function ActionDialRows({
  windowed,
  activeIndex,
  count,
  uid,
  preferredId,
  picker,
  releaseReel = false,
  distanceOf = linearDistance,
  fadeEdge = 2,
  rowRefs,
  onPick,
}: Readonly<{
  windowed: readonly (readonly [number, DialRowOption])[];
  activeIndex: number;
  count: number;
  uid: string;
  preferredId: string | null;
  picker: boolean;
  releaseReel?: boolean;
  distanceOf?: DialDistance;
  fadeEdge?: number;
  rowRefs: RefObject<Map<number, HTMLElement>>;
  onPick: (index: number, keyboardTime?: number) => void;
}>) {
  return windowed.map(([index, option]) => {
    const offset = distanceOf(index, activeIndex);
    const layout = rowLayout(offset, !picker, releaseReel, fadeEdge);
    return (
      <div
        key={option.id}
        id={`${uid}-${index}`}
        ref={node => {
          if (node) rowRefs.current.set(index, node);
          else rowRefs.current.delete(index);
        }}
        role='option'
        tabIndex={-1}
        aria-selected={offset === 0}
        aria-posinset={index + 1}
        aria-setsize={count}
        data-dial-offset={offset}
        data-preferred={option.id === preferredId ? 'true' : undefined}
        className={cn(
          'absolute flex h-12 min-h-12 items-center justify-center rounded-full text-sm tracking-tight text-foreground will-change-transform',
          picker
            ? 'inset-x-0 top-1/2 -translate-y-1/2 gap-2 px-10 font-medium'
            : 'inset-x-3 font-normal',
          releaseReel && 'gap-2.5'
        )}
        style={{
          top: picker ? undefined : ROW_ORIGIN_TOP_PX,
          transform: `translate3d(0, ${layout.y}px, 0) scale(${layout.scale})`,
          opacity: layout.opacity,
          pointerEvents: rowIsTappable(offset) ? 'auto' : 'none',
        }}
        onClick={() => onPick(index)}
        onKeyDown={event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          onPick(index, event.timeStamp);
        }}
      >
        {(releaseReel ? (option.rowIcon ?? option.icon) : option.icon) ? (
          <span
            className={cn(
              picker || releaseReel
                ? 'flex size-5 shrink-0 items-center [&_svg]:size-5'
                : DIAL_ICON_PINNED_CLASS,
              DIAL_ICON_OPTICAL_CLASS
            )}
            aria-hidden='true'
          >
            {releaseReel ? (option.rowIcon ?? option.icon) : option.icon}
          </span>
        ) : null}
        <span
          className={
            picker || releaseReel ? 'min-w-0 truncate' : DIAL_LABEL_CLASS
          }
        >
          {option.label}
        </span>
      </div>
    );
  });
}

export function ActionDialIconTrack({
  windowed,
  activeIndex,
  position,
  distanceOf = linearDistance,
  iconRefs,
}: Readonly<{
  windowed: readonly (readonly [number, DialChromeOption])[];
  activeIndex: number;
  position: number;
  distanceOf?: DialDistance;
  iconRefs: RefObject<Map<number, HTMLElement>>;
}>) {
  return (
    <span
      className='relative h-7 w-7 shrink-0 overflow-hidden [&_svg]:h-7 [&_svg]:w-7'
      aria-hidden='true'
      data-testid='action-dial-icon-track'
    >
      {windowed.map(([index, option]) =>
        Math.abs(distanceOf(index, activeIndex)) <= ICON_NEIGHBOURS &&
        option.icon ? (
          <span
            key={option.id}
            ref={node => {
              const map = iconRefs.current;
              if (!map) return;
              if (node) map.set(index, node);
              else map.delete(index);
            }}
            className='absolute inset-0 flex items-center justify-center will-change-transform'
            style={{
              transform: `translate3d(0, ${distanceOf(index, position) * 100}%, 0)`,
              opacity: Math.max(0, 1 - Math.abs(distanceOf(index, position))),
            }}
            data-testid={`action-dial-icon-${option.id}`}
          >
            <span className={DIAL_ICON_OPTICAL_CLASS}>{option.icon}</span>
          </span>
        ) : null
      )}
    </span>
  );
}

export function ActionDialSelectionCue({
  label,
  isPreferred,
  showHint,
  hintGlyphRef,
  multi,
  hintId,
  hint,
  showCaption = true,
}: Readonly<{
  label: string;
  isPreferred: boolean;
  showHint: boolean;
  hintGlyphRef: RefObject<HTMLSpanElement | null>;
  multi: boolean;
  hintId: string;
  hint: string | null;
  showCaption?: boolean;
}>) {
  const caption = (
    <p
      data-testid='action-dial-selection'
      className={cn(
        'text-center text-2xs font-normal text-tertiary-token',
        multi &&
          'transition-opacity duration-normal motion-reduce:transition-none',
        !multi && 'mt-1.5',
        isPreferred ? 'tracking-widest' : 'tracking-tight'
      )}
      aria-hidden={multi ? 'true' : undefined}
    >
      {isPreferred ? 'Remembered' : label}
    </p>
  );
  if (!multi) {
    return hint ? (
      <p id={hintId} className='mt-1 text-center text-xs text-primary-token'>
        {hint}
      </p>
    ) : showCaption ? (
      caption
    ) : null;
  }
  return (
    <div className='mt-1.5 flex min-h-5 flex-col items-center justify-center gap-0.5'>
      {showCaption ? caption : null}
      <div
        className='flex h-4 items-center justify-center'
        aria-hidden='true'
        data-testid='action-dial-hint'
        data-visible={showHint}
      >
        <span
          ref={hintGlyphRef}
          className={cn(
            'text-tertiary-token transition-opacity duration-normal motion-reduce:transition-none',
            showHint ? 'opacity-100' : 'opacity-0'
          )}
        >
          <svg
            viewBox='0 0 24 24'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.75'
            strokeLinecap='round'
            strokeLinejoin='round'
            className='h-3.5 w-3.5'
            aria-hidden='true'
          >
            <path d='m7 15 5 5 5-5' />
            <path d='m7 9 5-5 5 5' />
          </svg>
        </span>
      </div>
    </div>
  );
}

export function actionDialStreamIcon(
  count: number,
  active: DialChromeOption,
  track: ReactNode
): ReactNode {
  return count < 2 || !active.icon ? active.icon : track;
}

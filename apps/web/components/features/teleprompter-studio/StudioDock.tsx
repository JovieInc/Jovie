import { Button, IconButton, Kbd } from '@jovie/ui';
import {
  Eye,
  Gauge,
  Grid3x3,
  Layers,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Ref } from 'react';
import { cn } from '@/lib/utils';

interface StudioDockProps {
  readonly visible: boolean;
  readonly isRecording: boolean;
  readonly canRecord: boolean;
  /** Between takes the record button records an answer. */
  readonly between: boolean;
  readonly recordButtonRef?: Ref<HTMLButtonElement>;
  readonly followMode: 'voice' | 'speed';
  readonly grid: boolean;
  readonly peek: boolean;
  readonly lightOpen: boolean;
  readonly takesOpen: boolean;
  readonly takeCount: number;
  /** Absent when this browser cannot read questions aloud. */
  readonly voiceEnabled?: boolean;
  readonly onSpeed: () => void;
  readonly onToggleGrid: () => void;
  readonly onTogglePeek: () => void;
  readonly onToggleRecording: () => void;
  readonly onToggleLight: () => void;
  readonly onToggleVoice: () => void;
  readonly onToggleTakes: () => void;
}

/**
 * The dock is one pill when the space inside the ring light allows it, and
 * wrapped rows when it does not. The row gap keeps each control's 44px touch
 * area clear of its neighbours. Each side of the breakpoint names only its own
 * classes: a base class with an override loses when a later stylesheet repeats
 * the base class.
 */
const CONTROL = '@max-xl:grow @max-xl:basis-1/3';
const ICON = 'mr-1.5 size-3.5 @max-2xs:hidden';

/** The floating studio controls around the record button. */
export function StudioDock({
  visible,
  isRecording,
  canRecord,
  between,
  recordButtonRef,
  followMode,
  grid,
  peek,
  lightOpen,
  takesOpen,
  takeCount,
  voiceEnabled,
  onSpeed,
  onToggleGrid,
  onTogglePeek,
  onToggleRecording,
  onToggleLight,
  onToggleVoice,
  onToggleTakes,
}: StudioDockProps) {
  return (
    <div className='@container'>
      <section
        aria-label='Studio Controls'
        className={cn(
          'mx-auto flex items-center border border-default bg-surface-3 text-primary-token shadow-xl backdrop-blur-md transition-opacity duration-slow ease-out motion-reduce:transition-none @max-xl:max-w-sm @max-xl:flex-wrap @max-xl:gap-y-4 @max-xl:rounded-3xl @max-xl:px-1.5 @max-xl:py-3 @xl:w-fit @xl:gap-x-0.5 @xl:rounded-full @xl:p-1.5',
          visible ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
      >
        <Button
          variant='ghost'
          size='sm'
          className={CONTROL}
          disabled={followMode === 'voice' && isRecording}
          onClick={onSpeed}
        >
          <Gauge className={ICON} aria-hidden='true' />
          Speed
        </Button>
        <Button
          variant={grid ? 'secondary' : 'ghost'}
          size='sm'
          className={CONTROL}
          aria-pressed={grid}
          onClick={onToggleGrid}
        >
          <Grid3x3 className={ICON} aria-hidden='true' />
          Grid
        </Button>
        <Button
          variant={peek ? 'secondary' : 'ghost'}
          size='sm'
          className={CONTROL}
          aria-pressed={peek}
          onClick={onTogglePeek}
        >
          <Eye className={ICON} aria-hidden='true' />
          Peek
        </Button>

        <div className='flex justify-center @max-xl:basis-full'>
          <IconButton
            ref={recordButtonRef}
            variant='outline'
            size='xl'
            onClick={onToggleRecording}
            disabled={!canRecord}
            ariaLabel={
              isRecording
                ? 'Stop recording'
                : between
                  ? 'Record your answer'
                  : 'Start recording'
            }
            className='mx-1.5'
            data-testid='teleprompter-studio-record'
          >
            <span
              aria-hidden='true'
              className={cn(
                'block size-7.5 bg-error transition-transform duration-slow ease-out motion-reduce:transition-none',
                isRecording ? 'scale-50 rounded-sm' : 'rounded-full'
              )}
            />
          </IconButton>
        </div>

        <Button
          variant={lightOpen ? 'secondary' : 'ghost'}
          size='sm'
          className={CONTROL}
          aria-expanded={lightOpen}
          onClick={onToggleLight}
        >
          <Sun className={ICON} aria-hidden='true' />
          Light
        </Button>
        {voiceEnabled === undefined ? null : (
          <Button
            variant={voiceEnabled ? 'secondary' : 'ghost'}
            size='sm'
            className={CONTROL}
            aria-pressed={voiceEnabled}
            onClick={onToggleVoice}
          >
            {voiceEnabled ? (
              <Volume2 className={ICON} aria-hidden='true' />
            ) : (
              <VolumeX className={ICON} aria-hidden='true' />
            )}
            Voice
          </Button>
        )}
        <span
          aria-hidden='true'
          className='mx-1 h-4.5 w-px bg-surface-2 @max-xl:hidden'
        />
        <Button
          variant='ghost'
          size='sm'
          className={CONTROL}
          disabled={takeCount === 0 || isRecording}
          aria-expanded={takesOpen}
          onClick={onToggleTakes}
        >
          <Layers className={ICON} aria-hidden='true' />
          <span className='whitespace-nowrap'>
            Takes {takeCount > 0 ? takeCount : ''}
          </span>
        </Button>
        <span className='ml-1 @max-2xl:hidden'>
          <Kbd>Space</Kbd>
        </span>
      </section>
    </div>
  );
}

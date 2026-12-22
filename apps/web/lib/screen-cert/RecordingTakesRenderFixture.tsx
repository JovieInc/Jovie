'use client';

import '@/styles/system-b-app.css';
import type { CSSProperties } from 'react';
import {
  type StudioTake,
  StudioTakesSheet,
} from '@/components/features/teleprompter-studio/StudioTakesSheet';
import {
  DEFAULT_RING_LIGHT,
  ringLightStyle,
} from '@/lib/teleprompter/ring-light';

const TAKES: readonly StudioTake[] = [
  {
    id: 'take-fixture-1',
    number: 1,
    source: 'script',
    durationMs: 42_000,
    localUrl: '',
    status: 'saved',
    kept: true,
  },
  {
    id: 'take-fixture-2',
    number: 2,
    source: 'answer',
    question: 'What were you feeling the night you wrote it?',
    durationMs: 61_000,
    localUrl: '',
    status: 'saved',
    kept: false,
  },
  {
    id: 'take-fixture-3',
    number: 3,
    source: 'script',
    durationMs: 38_000,
    localUrl: '',
    status: 'uploading',
    kept: false,
  },
  {
    id: 'take-fixture-4',
    number: 4,
    source: 'script',
    durationMs: 35_000,
    localUrl: '',
    status: 'failed',
    kept: false,
  },
];

const noop = () => {};

/**
 * The studio's takes sheet in the frame TeleprompterStudio gives it, with one
 * take in every save state. Presentation only: nothing is recorded, uploaded
 * or kept.
 */
export function RecordingTakesRenderFixture() {
  return (
    <main
      data-testid='recording-takes-render-fixture'
      className='teleprompter-studio relative h-dvh overflow-hidden bg-base text-on-media/95'
      style={ringLightStyle(DEFAULT_RING_LIGHT) as CSSProperties}
    >
      <StudioTakesSheet
        title='Release day shout-out'
        takes={TAKES}
        onToggleKept={noop}
        onRetry={noop}
        onClose={noop}
        onDone={noop}
      />
    </main>
  );
}

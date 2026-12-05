'use client';

import type { MouseEvent } from 'react';
import { DemoReleasesExperience } from '@/components/features/demo/DemoReleasesExperience';
import {
  HERO_SHELL_INITIAL_RELEASE_ID,
  HERO_SHELL_RELEASES,
} from '@/components/features/demo/hero-shell-releases';

/** Swallows every click and context-menu so the capture can only be hovered. */
function inert(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
}

export function HeroShellCapture({ width }: { readonly width?: number }) {
  return (
    <div
      data-testid='hero-shell-capture'
      className='h-dvh w-full overflow-hidden'
      style={width ? { width, maxWidth: '100%' } : undefined}
      onClickCapture={inert}
      onAuxClickCapture={inert}
      onContextMenuCapture={inert}
      onDoubleClickCapture={inert}
    >
      <DemoReleasesExperience
        variant='founder'
        capturePlayer
        captureReleases={HERO_SHELL_RELEASES}
        initialReleaseId={HERO_SHELL_INITIAL_RELEASE_ID}
        hoverSelectsRelease
      />
    </div>
  );
}

'use client';

import type { ReactNode } from 'react';
import { useAudioChromeSnapshot } from '@/components/organisms/audio-chrome-state';
import { useReducedMotion } from '@/lib/hooks/useReducedMotion';
import { cn } from '@/lib/utils';

/**
 * ShellAudioDock — the shell-level dock row that hosts the full audio player
 * below the rounded main panel (JOV-6680).
 *
 * Visibility is driven entirely by `audio-chrome-state`: when
 * `fullPlayerVisible` flips true the dock's height animates 0 → player height
 * and the main panel's bottom edge slides up in lockstep (the dock is an
 * in-flow sibling below `<main>`); when it flips false the panel slides back
 * down and the player is gone. Idle/stopped playback reports
 * `fullPlayerVisible: false`, so dismissing or stopping playback collapses
 * the dock. The sidebar mini card keeps full/mini exclusivity (JOV-3511).
 *
 * Motion: the dock's height resolves in one frame (the main panel's top and
 * left never move); the content fades and rises 12px on `--duration-cinematic`
 * in and `--duration-slow` out, with `--ease-in-out`. The O handoff ghost
 * travels to the play button meanwhile (`useOHandoff`). Under
 * `prefers-reduced-motion` everything resolves instantly.
 */
export function ShellAudioDock({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const { fullPlayerVisible } = useAudioChromeSnapshot();
  const prefersReducedMotion = useReducedMotion();
  const open = fullPlayerVisible;

  // The height resolves in one frame on the press (the declared result of the
  // press); only the content fades, on the cinematic token in and the slow
  // token out. Duration tokens go to 0 under reduced motion.
  const duration = open ? 'var(--duration-cinematic)' : 'var(--duration-slow)';

  return (
    <div
      data-testid='shell-audio-dock'
      data-shell-audio-dock='true'
      data-shell-rail-motion='dock'
      data-state={open ? 'open' : 'closed'}
      aria-hidden={!open}
      inert={!open || undefined}
      className={cn(
        // Shell-elevation surface: same plane + radius tokens as the main
        // panel so the panel's bottom corners round against the dock.
        'shrink-0 overflow-hidden bg-(--app-shell-content-surface)',
        'lg:rounded-(--app-shell-radius) lg:shadow-(--app-shell-shadow)',
        className
      )}
      style={{
        maxHeight: open ? 'var(--app-shell-audio-bar-max-height)' : 0,
        marginTop: open ? 'var(--app-shell-gap)' : 0,
        transition: 'none',
      }}
    >
      <div
        data-testid='shell-audio-dock-content'
        style={{
          opacity: open ? 1 : 0,
          transform:
            prefersReducedMotion || open ? 'translateY(0)' : 'translateY(12px)',
          pointerEvents: open ? 'auto' : 'none',
          transition: prefersReducedMotion
            ? 'none'
            : `opacity ${duration} var(--ease-in-out), transform ${duration} var(--ease-in-out)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

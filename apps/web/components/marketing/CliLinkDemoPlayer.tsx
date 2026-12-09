'use client';

import { PlainButton } from '@jovie/ui';
import { Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CLI_LINK_DEMO_PLAY_LABEL,
  CLI_LINK_DEMO_VIDEO_LABEL,
} from '@/data/cliLandingCopy';
import { cn } from '@/lib/utils';

const DEMO_VIDEO_SRC = '/cli/jovie-link-demo-16x9.mp4';
const DEMO_POSTER_SRC = '/cli/jovie-link-demo-poster.jpg';
const DEMO_CAPTIONS_SRC = '/cli/jovie-link-demo.vtt';

export function CliLinkDemoPlayer({
  className,
}: Readonly<{ className?: string }>) {
  const [hasStarted, setHasStarted] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const handlePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    void video.play().then(() => setHasStarted(true));
  }, []);

  return (
    <div
      className={cn(
        'relative aspect-video w-full overflow-hidden rounded-xl border border-subtle bg-surface-0',
        className
      )}
      data-testid='cli-link-demo-player'
    >
      <video
        ref={videoRef}
        aria-label={CLI_LINK_DEMO_VIDEO_LABEL}
        className='relative z-10 h-full w-full object-contain'
        controls={hasStarted}
        playsInline
        poster={DEMO_POSTER_SRC}
        preload='none'
        onPlay={() => setHasStarted(true)}
      >
        <source src={DEMO_VIDEO_SRC} type='video/mp4' />
        <track
          default
          kind='captions'
          label='English'
          src={DEMO_CAPTIONS_SRC}
          srcLang='en'
        />
      </video>
      {!hasStarted && !prefersReducedMotion ? (
        <div className='absolute inset-0 z-20 flex items-center justify-center'>
          <PlainButton
            type='button'
            className='focus-ring-themed inline-flex items-center gap-2 rounded-full border border-subtle bg-surface-1/90 px-5 py-2.5 text-sm font-medium text-primary-token backdrop-blur-sm'
            data-testid='cli-link-demo-play'
            onClick={handlePlay}
          >
            <Play aria-hidden className='size-4' />
            {CLI_LINK_DEMO_PLAY_LABEL}
          </PlainButton>
        </div>
      ) : null}
    </div>
  );
}

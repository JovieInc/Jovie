'use client';

import { Button } from '@jovie/ui';
import { Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CLI_LINK_COMMAND,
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
        poster={prefersReducedMotion ? undefined : DEMO_POSTER_SRC}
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
      {!hasStarted ? (
        <div className='absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-surface-0 px-4'>
          <code
            aria-hidden='true'
            className='max-w-full break-words text-sm text-primary-token sm:text-base'
          >
            $ {CLI_LINK_COMMAND}
          </code>
          <Button
            type='button'
            variant='frosted'
            size='marketing'
            data-testid='cli-link-demo-play'
            onClick={handlePlay}
          >
            <Play aria-hidden className='size-4' />
            {CLI_LINK_DEMO_PLAY_LABEL}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function CliCopyCommandButton({
  command,
  label = 'Copy command',
  testId = 'cli-copy-link-command',
}: Readonly<{
  command: string;
  label?: string;
  testId?: string;
}>) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(command);
      setStatus('copied');
      window.setTimeout(() => setStatus('idle'), 2000);
    } catch {
      setStatus('failed');
      window.setTimeout(() => setStatus('idle'), 2000);
    }
  }, [command]);

  const visibleLabel =
    status === 'copied'
      ? 'Copied'
      : status === 'failed'
        ? 'Copy failed'
        : label;

  return (
    <Button
      type='button'
      variant='frosted-outline'
      size='marketing'
      data-testid={testId}
      onClick={() => void handleCopy()}
    >
      {visibleLabel}
    </Button>
  );
}

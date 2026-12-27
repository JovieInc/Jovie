'use client';

import { Button, IconButton } from '@jovie/ui';
import { Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PlayIcon } from '@/components/atoms/PlayIcon';
import { useMediaCanvasTransportController } from '@/components/organisms/media-canvas/useMediaCanvasTransportController';
import { formatDuration } from '@/lib/utils/formatDuration';
import { useFilmLight } from './useFilmLight';
import { useFilmStage } from './useFilmStage';
import './chat-film.css';

const FILM_LOAD_ERROR = "This film didn't load";

interface ChatFilmProps {
  readonly src: string;
  readonly poster?: string;
  readonly title: string;
  readonly detail?: string;
  readonly action?: { label: string; href: string };
  readonly width: number;
  readonly height: number;
}

function usePreferences() {
  const [prefs, set] = useState({
    reduce: true,
    still: true,
    light: false,
    hidden: true,
  });
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const transparency = matchMedia('(prefers-reduced-transparency: reduce)');
    const data = matchMedia('(prefers-reduced-data: reduce)');
    const connection = (
      navigator as Navigator & {
        connection?: EventTarget & { saveData?: boolean };
      }
    ).connection;
    const sync = () => {
      const still = motion.matches || data.matches || !!connection?.saveData;
      set({
        reduce: motion.matches,
        still,
        light: !still && !transparency.matches,
        hidden: document.hidden,
      });
    };
    sync();
    const queries = [motion, transparency, data, connection];
    for (const query of queries) query?.addEventListener?.('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      for (const query of queries) query?.removeEventListener?.('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  return prefs;
}

export function ChatFilm({
  src,
  poster,
  title,
  detail,
  action,
  width,
  height,
}: ChatFilmProps) {
  const { reduce, still, light, hidden } = usePreferences();
  const { frame, wide, blocked, toggle } = useFilmStage(reduce);
  const video = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(0);
  const [started, setStarted] = useState(false);
  const [manual, setManual] = useState<boolean>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(() => {
    try {
      return sessionStorage.getItem('chat-film-sound') !== 'on';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const preload = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setNear(true);
          preload.disconnect();
        }
      },
      { rootMargin: '400px 0px' }
    );
    const observe = new IntersectionObserver(
      ([entry]) => {
        // A tall portrait may exceed the viewport, even when it fills the panel.
        const ratio =
          entry.intersectionRect.height /
          Math.min(
            entry.boundingClientRect.height,
            entry.rootBounds?.height || Infinity
          );
        setVisible(entry.isIntersecting ? Math.min(1, ratio) : 0);
      },
      { threshold: Array.from({ length: 21 }, (_, i) => i / 20) }
    );
    preload.observe(element);
    observe.observe(element);
    return () => {
      preload.disconnect();
      observe.disconnect();
    };
  }, [frame]);

  useEffect(() => {
    if (!near || !poster) {
      setReady(near);
      return;
    }
    const image = new Image();
    image.onload = image.onerror = () => setReady(true);
    image.src = poster;
    return () => {
      image.onload = image.onerror = null;
    };
  }, [near, poster]);

  useEffect(() => {
    if (visible >= 0.5) setStarted(true);
    else if (!visible) setStarted(false);
  }, [visible]);
  const load = !!src && ready && (!still || manual !== undefined) && !failed;
  const allowed = !!visible && !hidden && !blocked;
  const play = load && allowed && (manual ?? (!still && started));
  useEffect(() => {
    const media = video.current;
    if (!media || !load) return;
    if (!play) {
      media.pause();
      return;
    }
    let cancelled = false;
    media.play().catch(error => {
      if (cancelled || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') setManual(false);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
      media.pause();
    };
  }, [play, load]);
  const item = useMemo(
    () => ({ kind: 'video' as const, src, alt: title }),
    [src, title]
  );
  const { attachVideo } = useMediaCanvasTransportController({
    open: !muted && playing,
    current: item,
    at: 0,
    count: 1,
    step: () => {},
  });
  useEffect(() => {
    attachVideo(video.current);
    return () => attachVideo(null);
  }, [attachVideo]);
  useFilmLight(
    video,
    light && near && !failed,
    allowed ? Math.min(1, visible * 2) * (wide ? 1 : 0.35) : 0,
    playing
  );

  function sound() {
    setMuted(!muted);
    try {
      sessionStorage.setItem('chat-film-sound', muted ? 'on' : 'off');
    } catch {
      /* private window */
    }
  }
  const Expand = wide ? Minimize2 : Maximize2;
  const Sound = muted ? VolumeX : Volume2;
  const showPlay = !playing && (still || manual === false);
  return (
    <figure className='chat-film w-full min-w-0' aria-label={title}>
      <div
        ref={frame}
        className='chat-film-frame'
        data-wide={wide}
        style={{ aspectRatio: Math.max(0.8, Math.min(2.39, width / height)) }}
      >
        <video
          ref={video}
          crossOrigin='anonymous'
          src={load ? src : undefined}
          poster={near ? poster : undefined}
          muted={muted}
          loop
          playsInline
          preload='metadata'
          // Pressing the picture is a shortcut for the full width button.
          onClick={e => toggle(e.clientY)}
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => {
            if (load) {
              setFailed(true);
              setPlaying(false);
            }
          }}
          onDurationChange={e =>
            setDuration(
              Number.isFinite(e.currentTarget.duration)
                ? e.currentTarget.duration
                : 0
            )
          }
          onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
        />
        {failed ? (
          <div className='chat-film-error' role='status'>
            {FILM_LOAD_ERROR}
            <Button
              variant='link'
              size='sm'
              onClick={() => {
                setFailed(false);
                setManual(true);
              }}
            >
              Try Again
            </Button>
          </div>
        ) : (
          <>
            <div className='chat-film-controls'>
              <Button
                variant='frosted'
                size='sm'
                aria-hidden={showPlay}
                tabIndex={showPlay ? -1 : 0}
                aria-label={(playing ? 'Pause ' : 'Play ') + title}
                onClick={() => setManual(!playing)}
              >
                {formatDuration(1000 * Math.max(0, duration - time))}
              </Button>
              <IconButton
                variant='frosted'
                size='md'
                aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
                onClick={sound}
              >
                <Sound size={16} />
              </IconButton>
              <IconButton
                variant='frosted'
                size='md'
                aria-label={
                  wide ? 'Back to normal width' : 'Open to full width'
                }
                onClick={() => toggle()}
              >
                <Expand size={16} />
              </IconButton>
            </div>
            {showPlay && (
              <div className='chat-film-play'>
                <IconButton
                  variant='frosted'
                  size='xl'
                  aria-label={'Play ' + title}
                  onClick={() => setManual(true)}
                >
                  <PlayIcon size={16} />
                </IconButton>
              </div>
            )}
            {wide && (
              <span
                className='chat-film-progress'
                style={{
                  transform: 'scaleX(' + (duration ? time / duration : 0) + ')',
                }}
              />
            )}
          </>
        )}
      </div>
      <figcaption className='flex items-center gap-2 pt-2'>
        <span className='truncate chat-film-title font-semibold text-primary-token'>
          {title}
        </span>
        {detail && (
          <span className='truncate text-sm text-secondary-token'>
            {detail}
          </span>
        )}
        {action && (
          <a
            className='chat-film-action ms-auto shrink-0 truncate rounded-full bg-surface-2 px-3 py-1 text-app font-medium'
            href={action.href}
          >
            {action.label}
          </a>
        )}
      </figcaption>
    </figure>
  );
}

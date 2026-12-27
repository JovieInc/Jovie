'use client';
import { type RefObject, useEffect, useRef } from 'react';

function paintFilm(context: CanvasRenderingContext2D, video: HTMLVideoElement) {
  context.drawImage(video, 0, 0, 12, 8);
}

export function useFilmLight(
  video: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
  opacity: number,
  playing: boolean
) {
  const last = useRef(-Infinity);
  const wash = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const media = video.current;
    const panel = media?.closest('[data-testid="chat-workspace"]');
    if (!enabled || !media || !panel) return;
    const canvas = document.createElement('canvas');
    canvas.width = 12;
    canvas.height = 8;
    canvas.ariaHidden = 'true';
    canvas.className = 'chat-film-light';
    panel.prepend(canvas);
    wash.current = canvas;
    return () => {
      canvas.remove();
      wash.current = null;
    };
  }, [enabled, video]);

  useEffect(() => {
    const canvas = wash.current;
    const media = video.current;
    if (!canvas || !media || !enabled) return;
    canvas.style.opacity = String(opacity);
    if (!opacity) return;
    const context = canvas.getContext('2d', {
      alpha: false,
      willReadFrequently: true,
    });
    if (!context) return;
    const draw = () => {
      const now = performance.now();
      if (media.readyState < 2 || now - last.current < 1000 / 12) return;
      last.current = now;
      paintFilm(context, media);
    };
    draw();
    if (!playing) return;
    const timer = setInterval(draw, Math.ceil(1000 / 12));
    return () => clearInterval(timer);
  }, [enabled, opacity, playing, video]);
}

'use client';
import { type RefObject, useEffect, useRef } from 'react';

// Downscaling the entire source with drawImage can synchronously convert
// millions of pixels. Read a 2x2 patch at each cell centre instead.
async function paintFilm(
  context: CanvasRenderingContext2D,
  video: HTMLVideoElement
) {
  const { width, height } = context.canvas;
  let frame: VideoFrame | undefined;
  try {
    frame = new VideoFrame(video);
    const pixels = context.createImageData(width, height);
    const patch = new Uint8Array(16);
    for (let i = 0; i < width * height; i++) {
      const x =
        Math.floor((((i % width) + 0.5) * frame.codedWidth) / width / 2) * 2;
      const y =
        Math.floor(
          ((Math.floor(i / width) + 0.5) * frame.codedHeight) / height / 2
        ) * 2;
      await frame.copyTo(patch, {
        format: 'RGBA',
        rect: { x, y, width: 2, height: 2 },
      });
      pixels.data.set(patch.subarray(0, 4), 4 * i);
    }
    context.putImageData(pixels, 0, 0);
  } catch {
    // Older browsers and cross-origin media without WebCodecs access.
    if (video.readyState >= 2) context.drawImage(video, 0, 0, width, height);
  } finally {
    frame?.close();
  }
}

export function useFilmLight(
  video: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
  opacity: number,
  playing: boolean
) {
  const busy = useRef(false);
  const last = useRef(-Infinity);
  const wash = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const media = video.current;
    const panel = media?.closest('[data-testid="chat-workspace"]');
    if (!enabled || !media || !panel) return;
    const canvas = document.createElement('canvas');
    canvas.width = 3;
    canvas.height = 2;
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
      if (
        busy.current ||
        media.readyState < 2 ||
        now - last.current < 1000 / 12
      )
        return;
      last.current = now;
      busy.current = true;
      void paintFilm(context, media).finally(() => {
        busy.current = false;
      });
    };
    draw();
    if (!playing) return;
    const timer = setInterval(draw, Math.ceil(1000 / 12));
    return () => clearInterval(timer);
  }, [enabled, opacity, playing, video]);
}

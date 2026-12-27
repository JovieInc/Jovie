'use client';
import { type RefObject, useEffect, useRef } from 'react';

// Downscaling the entire source with drawImage can synchronously convert
// millions of pixels. Read two narrow scanlines, independent of source height.
async function paintFilm(
  context: CanvasRenderingContext2D,
  video: HTMLVideoElement
) {
  const { width, height } = context.canvas;
  let frame: VideoFrame | undefined;
  try {
    frame = new VideoFrame(video);
    // Planar SDR frames can be sampled without a full colour conversion.
    const planar =
      frame.format === 'I420' &&
      !frame.colorSpace.fullRange &&
      frame.colorSpace.matrix === 'bt709';
    const pixels = context.createImageData(width, height);
    const line = new Uint8Array(frame.codedWidth * 8);
    for (let row = 0; row < height; row++) {
      const y = Math.floor(((row + 0.5) * frame.codedHeight) / height / 2) * 2;
      const layout = await frame.copyTo(line, {
        format: planar ? undefined : 'RGBA',
        rect: { x: 0, y, width: frame.codedWidth, height: 2 },
      });
      for (let col = 0; col < width; col++) {
        const x = Math.floor(((col + 0.5) * frame.codedWidth) / width);
        const index = 4 * (row * width + col);
        if (!planar) {
          pixels.data.set(line.subarray(x * 4, x * 4 + 4), index);
          continue;
        }
        // Limited-range Rec. 709, with one chroma pair per 2x2 luma block.
        const luma = 1.164 * (line[layout[0].offset + x] - 16);
        const u = line[layout[1].offset + Math.floor(x / 2)] - 128;
        const v = line[layout[2].offset + Math.floor(x / 2)] - 128;
        pixels.data.set(
          [
            luma + 1.793 * v,
            luma - 0.213 * u - 0.533 * v,
            luma + 2.112 * u,
            255,
          ],
          index
        );
      }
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
    if (!playing) {
      draw();
      return;
    }
    if (media.requestVideoFrameCallback) {
      let idle: number | undefined;
      let callback: number;
      const next = () => {
        // Leave paint and resize work first claim on the frame budget.
        if (typeof requestIdleCallback !== 'function') draw();
        else if (idle === undefined) {
          idle = requestIdleCallback(deadline => {
            idle = undefined;
            if (deadline.timeRemaining() >= 4) draw();
          });
        }
        callback = media.requestVideoFrameCallback(next);
      };
      callback = media.requestVideoFrameCallback(next);
      return () => {
        media.cancelVideoFrameCallback(callback);
        if (idle !== undefined) cancelIdleCallback(idle);
      };
    }
    const timer = setInterval(draw, Math.ceil(1000 / 12));
    return () => clearInterval(timer);
  }, [enabled, opacity, playing, video]);
}

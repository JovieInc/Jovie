'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  publishMediaCanvasTransport,
  registerMediaCanvasTransport,
} from '@/components/organisms/audio-chrome-state';
import {
  pausePlaybackForInterruption,
  resumePlaybackAfterInterruption,
} from '@/components/organisms/release-sidebar/useTrackAudioPlayer';
import {
  IDLE_VIDEO_STATE,
  type MediaCanvasItem,
  type VideoPlaybackState,
} from './media-canvas-types';

export function useMediaCanvasTransportController({
  open,
  current,
  at,
  count,
  step,
}: {
  readonly open: boolean;
  readonly current: MediaCanvasItem | undefined;
  readonly at: number;
  readonly count: number;
  readonly step: (delta: number) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Kept in state as well as a ref: the dialog portals in after the first commit.
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(
    null
  );
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    setVideoElement(element);
  }, []);
  const audioHoldRef = useRef(false);
  const [videoState, setVideoState] =
    useState<VideoPlaybackState>(IDLE_VIDEO_STATE);
  // Dock commands act on the current item whenever they fire, so the
  // controller reads through a ref that always points at the latest step.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  const toggleVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, []);

  // Own the dock's transport while open, photos included (next/previous).
  useEffect(() => {
    if (!open) return;
    return registerMediaCanvasTransport({
      toggle: () => toggleVideo(),
      seek: time => {
        const video = videoRef.current;
        if (!video || !Number.isFinite(time)) return;
        if (!Number.isFinite(video.duration) || video.duration === 0) return;
        video.currentTime = Math.max(0, Math.min(time, video.duration));
      },
      next: () => stepRef.current(1),
      previous: () => stepRef.current(-1),
    });
  }, [open, toggleVideo]);

  // Video events publish playback state; `play` takes an audio-interruption
  // hold so the shell track pauses while the canvas owns playback.
  useEffect(() => {
    const video = videoElement;
    if (!open || !current || current.kind !== 'video' || !video) {
      setVideoState(IDLE_VIDEO_STATE);
      return;
    }

    const releaseHold = () => {
      if (!audioHoldRef.current) return;
      audioHoldRef.current = false;
      resumePlaybackAfterInterruption();
    };
    const sync = () =>
      setVideoState({
        isPlaying: !video.paused && !video.ended,
        currentTime: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
      });
    const onPlay = () => {
      if (!audioHoldRef.current) {
        audioHoldRef.current = true;
        pausePlaybackForInterruption();
      }
      sync();
    };

    const listeners: [string, () => void][] = [
      ['play', onPlay],
      ['pause', releaseHold],
      ['ended', releaseHold],
      ...[
        'pause',
        'ended',
        'timeupdate',
        'durationchange',
        'loadedmetadata',
      ].map((type): [string, () => void] => [type, sync]),
    ];
    for (const [type, fn] of listeners) video.addEventListener(type, fn);
    sync();
    return () => {
      for (const [type, fn] of listeners) video.removeEventListener(type, fn);
      releaseHold();
      setVideoState(IDLE_VIDEO_STATE);
    };
  }, [open, current, videoElement]);

  // Publish the transport snapshot the dock renders.
  useEffect(() => {
    if (!open || !current) return;
    publishMediaCanvasTransport({
      title: current.label ?? current.alt,
      index: at,
      count: count,
      isVideo: current.kind === 'video',
      isPlaying: videoState.isPlaying,
      currentTime: videoState.currentTime,
      duration: videoState.duration,
      hasNext: at < count - 1,
      hasPrevious: at > 0,
    });
  }, [open, current, at, count, videoState]);

  return { attachVideo, toggleVideo };
}

// The active asset can be outside either overflow axis on open, step or resize.
export function revealSelectedThumb(thumb: HTMLButtonElement | null) {
  if (!thumb) return;
  const reveal = () =>
    thumb.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'instant',
    });
  reveal();
  const rail = thumb.parentElement;
  if (!rail || typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(reveal);
  observer.observe(rail);
  return () => observer.disconnect();
}

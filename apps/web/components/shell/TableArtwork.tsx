'use client';

import Image from 'next/image';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { ArtworkFallbackTile } from '@/components/atoms/ArtworkFallbackTile';
import { ArtworkFrame } from '@/components/atoms/ArtworkFrame';
import { isProxiableDspDomain } from '@/lib/utils/dsp-images';
import { muteArtwork } from './muted-artwork';
import styles from './TableArtwork.module.css';

interface Props {
  readonly src: string;
  readonly title: string;
  readonly size?: number;
}

export function TableArtwork(props: Props) {
  return <Cover key={props.src} {...props} />;
}

function Cover({ src, title, size }: Props) {
  const { resolvedTheme } = useTheme();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [mode, setMode] = useState<'accent' | 'gray' | 'failed'>('accent');

  useEffect(() => {
    const layer = canvas.current;
    if (!image || !layer || mode !== 'accent') return;
    const style = getComputedStyle(layer);
    const tokens = ['blue', 'purple', 'pink'].map(name =>
      style.getPropertyValue(`--color-accent-${name}`).trim()
    );
    if (!tokens.every(token => /^#[\da-f]{6}$/i.test(token))) return;
    const scale =
      (2 * (size ?? image.clientWidth)) /
      Math.max(image.naturalWidth, image.naturalHeight);
    layer.width = Math.max(1, Math.round(image.naturalWidth * scale));
    layer.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = layer.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(image, 0, 0, layer.width, layer.height);
    const pixels = ctx.getImageData(0, 0, layer.width, layer.height);
    muteArtwork(pixels.data, tokens);
    ctx.putImageData(pixels, 0, 0);
    layer.dataset.ready = 'true';
  }, [image, mode, size, resolvedTheme]);

  const failed = !src || mode === 'failed';
  const content = failed ? (
    <ArtworkFallbackTile seed={title} size='thumbnail' />
  ) : (
    <div className={styles.muted} aria-hidden='true'>
      <Image
        key={mode}
        crossOrigin={mode === 'accent' ? 'anonymous' : undefined}
        src={src}
        alt=''
        className='h-full w-full object-contain'
        width={size ?? 48}
        height={size ?? 48}
        // Music services store 640px and larger originals, about 100KB per row
        // served direct. Ask for the drawn size, and go direct if that fails.
        unoptimized={mode === 'gray' || !isProxiableDspDomain(src)}
        loading='lazy'
        onLoad={event => setImage(event.currentTarget)}
        // Some CDNs allow display but deny canvas access. Keep the original usable.
        onError={() => setMode(mode === 'accent' ? 'gray' : 'failed')}
      />
      <canvas ref={canvas} />
    </div>
  );
  return size ? (
    <ArtworkFrame
      size={size}
      style={{ width: size, height: size }}
      data-artwork-state={failed ? 'fallback' : 'image'}
    >
      {content}
    </ArtworkFrame>
  ) : (
    content
  );
}

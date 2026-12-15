'use client';

import { memo } from 'react';
import { getSocialIconRowMark } from '@/lib/social-icons/row-mark';
import { cn } from '@/lib/utils';
import { getContrastTextOnBrand } from '@/lib/utils/color';

interface SocialIconRowMarkProps {
  readonly platform: string;
  readonly className?: string;
}

function SocialIconRowMarkInner({
  platform,
  className,
}: Readonly<SocialIconRowMarkProps>) {
  const mark = getSocialIconRowMark(platform);
  if (!mark) return null;

  const background = `#${mark.hex}`;
  const foreground = getContrastTextOnBrand(background);

  return (
    <span
      className={cn(
        'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md',
        className
      )}
      style={{ backgroundColor: background, color: foreground }}
      aria-hidden
      data-testid='social-icon-row-mark'
      data-platform={platform}
    >
      <svg
        className='h-3.5 w-3.5'
        viewBox={mark.viewBox}
        fill='currentColor'
        aria-hidden
      >
        <path d={mark.path} />
      </svg>
    </span>
  );
}

export const SocialIconRowMark = memo(SocialIconRowMarkInner);

import Image from 'next/image';
import { cn } from '@/lib/utils';

export type MarketingSurfaceVariant =
  | 'floating'
  | 'panel'
  | 'phone-inset'
  | 'product-callout';
export type MarketingGlowTone = 'violet' | 'blue' | 'teal' | 'amber' | 'none';
export type MarketingSurfaceChrome = 'framed' | 'full-bleed';

export interface MarketingSurfaceCardProps {
  readonly src?: string;
  readonly alt?: string;
  readonly aspectRatio?: string;
  readonly objectPosition?: string;
  readonly variant?: MarketingSurfaceVariant;
  readonly glowTone?: MarketingGlowTone;
  readonly priority?: boolean;
  readonly testId?: string;
  readonly chrome?: MarketingSurfaceChrome;
  readonly className?: string;
  readonly imageClassName?: string;
  readonly contentClassName?: string;
  /** Override the default sizes hint for the inner next/image. */
  readonly imageSizes?: string;
  /** Product-language label shown in the shared callout chrome. */
  readonly label?: string;
  /** Optional current-state label, for example "Release Alerts". */
  readonly stateLabel?: string;
  readonly children?: React.ReactNode;
}

const VARIANT_CLASS_NAMES: Record<MarketingSurfaceVariant, string> = {
  floating:
    'border-glass-edge bg-gradient-to-b from-(--color-bg-surface-2) to-(--color-bg-page) shadow-xl',
  panel:
    'border-subtle bg-gradient-to-b from-(--color-bg-surface-3) to-(--color-bg-page) shadow-lg',
  'phone-inset':
    'border-glass-edge bg-gradient-to-b from-(--color-bg-surface-2) to-(--color-bg-base) shadow-xl',
  'product-callout': 'border-subtle bg-surface-0 shadow-card',
};

const glowImage = (token: string, strength: number) =>
  `radial-gradient(circle at top, color-mix(in oklab, var(${token}) ${strength}%, transparent), transparent 58%)`;

const GLOW_STYLES: Record<MarketingGlowTone, { backgroundImage?: string }> = {
  violet: { backgroundImage: glowImage('--color-accent-purple', 22) },
  blue: { backgroundImage: glowImage('--color-accent-blue', 18) },
  teal: { backgroundImage: glowImage('--color-accent-teal', 16) },
  amber: { backgroundImage: glowImage('--color-accent-orange', 18) },
  none: {},
};

export function MarketingSurfaceCard({
  src,
  alt,
  aspectRatio,
  objectPosition = 'center top',
  variant = 'panel',
  glowTone = 'violet',
  priority = false,
  testId,
  chrome,
  className,
  imageSizes,
  imageClassName,
  contentClassName,
  label,
  stateLabel,
  children,
}: Readonly<MarketingSurfaceCardProps>) {
  const resolvedChrome = chrome ?? (src ? 'full-bleed' : 'framed');

  return (
    <div
      data-testid={testId}
      data-marketing-product-callout={
        variant === 'product-callout' ? 'true' : undefined
      }
      className={cn(
        'marketing-rounded-frame relative',
        resolvedChrome === 'framed' && 'border backdrop-blur-sm',
        VARIANT_CLASS_NAMES[variant],
        className
      )}
      style={aspectRatio ? { aspectRatio } : undefined}
    >
      <div
        aria-hidden='true'
        className='pointer-events-none absolute inset-0'
        style={GLOW_STYLES[glowTone]}
      />
      {resolvedChrome === 'framed' ? (
        <>
          <div
            aria-hidden='true'
            className='pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-gradient-to-r from-transparent via-on-media/50 to-transparent'
          />
          <div
            aria-hidden='true'
            className='pointer-events-none absolute inset-px rounded-[inherit] border border-subtle'
          />
        </>
      ) : null}

      {label || stateLabel ? (
        <div className='relative z-20 flex min-h-12 items-center justify-between gap-4 border-b border-subtle px-5 py-3 sm:px-6'>
          {label ? (
            <p className='text-xs font-semibold tracking-tight text-primary-token'>
              {label}
            </p>
          ) : (
            <span />
          )}
          {stateLabel ? (
            <span className='font-mono text-3xs tracking-tight text-tertiary-token'>
              {stateLabel}
            </span>
          ) : null}
        </div>
      ) : null}

      {src ? (
        <Image
          src={src}
          alt={alt ?? ''}
          fill
          priority={priority}
          sizes={imageSizes ?? '(max-width: 1024px) 100vw, 900px'}
          className={cn('object-cover', imageClassName)}
          style={{ objectPosition }}
        />
      ) : null}

      {children ? (
        <div
          className={cn(
            'relative z-20 h-full w-full min-w-0',
            contentClassName
          )}
        >
          {children}
        </div>
      ) : null}

      <div
        aria-hidden='true'
        className='pointer-events-none absolute inset-0 bg-gradient-to-b from-on-media/5 via-transparent via-25% to-ink-on-media/20'
      />
    </div>
  );
}

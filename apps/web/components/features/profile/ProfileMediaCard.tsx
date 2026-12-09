'use client';

import { Button } from '@jovie/ui';
import {
  Bell,
  CalendarPlus,
  ChevronRight,
  type LucideIcon,
  MapPin,
  Play,
  ShoppingBag,
  Ticket,
} from 'lucide-react';
import Link from 'next/link';
import { type MouseEvent, useEffect, useMemo, useState } from 'react';
import { ImageWithFallback } from '@/components/atoms/ImageWithFallback';
import { cn } from '@/lib/utils';

type ProfileMediaCardAccent = 'blue' | 'orange' | 'pink' | 'purple' | 'green';
type ProfileMediaCardRatio = 'square' | 'portrait' | 'landscape' | 'compact';
type ProfileMediaCardFallback = 'release' | 'avatar' | 'generic';
type ProfileMediaCardIcon =
  | 'Bell'
  | 'CalendarPlus'
  | 'Play'
  | 'ShoppingBag'
  | 'Ticket';

export type ProfileMediaCardCountdown = {
  readonly targetDate: Date | string;
  readonly label?: string;
  readonly now?: Date;
};

export type ProfileMediaCardDatePill = {
  readonly month: string;
  readonly day: string;
  readonly meta?: string;
};

export type ProfileMediaCardStatus = {
  readonly label: '24 hours left' | 'Almost gone' | string;
  readonly tone?: ProfileMediaCardAccent;
};

export type ProfileMediaCardAction = {
  readonly label: string;
  readonly ariaLabel?: string;
  readonly href?: string | null;
  readonly onClick?: (event: MouseEvent<HTMLElement>) => void;
  readonly icon?: ProfileMediaCardIcon;
  readonly disabled?: boolean;
  readonly showChevron?: boolean;
  readonly external?: boolean;
};

export interface ProfileMediaCardProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle?: string | null;
  readonly locationLabel?: string | null;
  readonly secondaryLocationLabel?: string | null;
  readonly imageUrl?: string | null;
  readonly imageAlt: string;
  readonly fallbackVariant?: ProfileMediaCardFallback;
  readonly accent?: ProfileMediaCardAccent;
  readonly ratio?: ProfileMediaCardRatio;
  readonly countdown?: ProfileMediaCardCountdown | null;
  readonly datePill?: ProfileMediaCardDatePill | null;
  readonly status?: ProfileMediaCardStatus | null;
  readonly action?: ProfileMediaCardAction | null;
  readonly secondaryAction?: ProfileMediaCardAction | null;
  readonly priority?: boolean;
  readonly className?: string;
  readonly imageClassName?: string;
  readonly dataTestId?: string;
}

const ACCENT_CLASS_NAMES: Record<ProfileMediaCardAccent, string> = {
  blue: 'text-accent-blue-text',
  orange: 'text-accent-orange',
  pink: 'text-accent-pink-text',
  purple: 'text-accent-purple-text',
  green: 'text-accent-green',
};

const ACTION_ICONS: Record<ProfileMediaCardIcon, LucideIcon> = {
  Bell,
  CalendarPlus,
  Play,
  ShoppingBag,
  Ticket,
};

const RATIO_CLASS_NAMES: Record<ProfileMediaCardRatio, string> = {
  square: 'aspect-square',
  // Standard 4:5 card shape from the profile composition layer (#11899).
  portrait: 'aspect-card-standard',
  landscape: 'aspect-[5/3] min-h-36',
  compact: 'aspect-[3/4]',
};

const CONTENT_CLASS_NAMES: Record<ProfileMediaCardRatio, string> = {
  square: 'p-4',
  portrait: 'p-4',
  landscape: 'max-w-[66%] justify-center px-4 py-5',
  compact: 'p-2',
};

type CountdownParts = {
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
  readonly total: number;
};

function getCountdownParts(targetDate: Date, now: Date): CountdownParts {
  const total = targetDate.getTime() - now.getTime();
  if (total <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, total: 0 };
  }

  return {
    total,
    days: Math.floor(total / 86_400_000),
    hours: Math.floor((total % 86_400_000) / 3_600_000),
    minutes: Math.floor((total % 3_600_000) / 60_000),
    seconds: Math.floor((total % 60_000) / 1000),
  };
}

function formatTwoDigit(value: number): string {
  return value.toString().padStart(2, '0');
}

function CountdownGrid({
  countdown,
  compact,
}: Readonly<{
  countdown: ProfileMediaCardCountdown;
  compact: boolean;
}>) {
  const targetDate = useMemo(
    () => new Date(countdown.targetDate),
    [countdown.targetDate]
  );
  const [parts, setParts] = useState<CountdownParts | null>(() =>
    countdown.now ? getCountdownParts(targetDate, countdown.now) : null
  );

  useEffect(() => {
    if (countdown.now) {
      setParts(getCountdownParts(targetDate, countdown.now));
      return;
    }

    setParts(getCountdownParts(targetDate, new Date()));
    const timer = window.setInterval(() => {
      setParts(getCountdownParts(targetDate, new Date()));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [countdown.now, targetDate]);

  if (Number.isNaN(targetDate.getTime()) || (parts && parts.total <= 0)) {
    return null;
  }

  const visibleParts = parts ?? {
    total: 1,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  };
  const cells = [
    ['Days', formatTwoDigit(visibleParts.days)],
    ['Hrs', formatTwoDigit(visibleParts.hours)],
    ['Min', formatTwoDigit(visibleParts.minutes)],
    ['Sec', formatTwoDigit(visibleParts.seconds)],
  ] as const;
  const isPendingClientTime = parts === null;

  return (
    <div
      className={cn(
        'space-y-2',
        compact && 'space-y-1',
        isPendingClientTime && 'invisible'
      )}
      aria-hidden={isPendingClientTime || undefined}
    >
      {countdown.label ? (
        <span
          className={cn(
            'block font-medium tracking-tight text-on-media/70',
            compact ? 'text-3xs' : 'text-xs'
          )}
        >
          {countdown.label}
        </span>
      ) : null}
      <div className={cn('grid grid-cols-4', compact ? 'gap-1.5' : 'gap-3.5')}>
        {cells.map(([label, value]) => (
          <div key={label} className='min-w-0'>
            <span
              className={cn(
                'block font-bold leading-none tracking-[-0.018em] text-(--color-text-tooltip) tabular-nums',
                compact ? 'text-2xs' : 'text-3xl'
              )}
            >
              {value}
            </span>
            <span className='mt-1 block text-3xs font-semibold tracking-[0.12em] text-on-media/60'>
              {label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DatePill({
  datePill,
  compact,
}: Readonly<{
  datePill: ProfileMediaCardDatePill;
  compact: boolean;
}>) {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col items-center justify-center border border-glass-edge bg-glass-surface text-(--color-text-tooltip) shadow-md backdrop-blur-xl',
        compact
          ? 'min-w-8 rounded-lg px-1.5 py-1'
          : 'min-w-16 rounded-2xl px-3 py-2.5'
      )}
    >
      <span className='text-3xs font-semibold tracking-[0.12em]'>
        {datePill.month}
      </span>
      <span
        className={cn(
          'font-bold leading-none tracking-tighter tabular-nums',
          compact ? 'mt-0.5 text-xs' : 'mt-1 text-xl'
        )}
      >
        {datePill.day}
      </span>
      {datePill.meta && !compact ? (
        <span className='mt-1 text-3xs font-medium tracking-[0.06em] text-on-media/70'>
          {datePill.meta}
        </span>
      ) : null}
    </div>
  );
}

function CardAction({
  action,
  compact,
}: Readonly<{
  action: ProfileMediaCardAction;
  compact: boolean;
}>) {
  const Icon = action.icon ? ACTION_ICONS[action.icon] : null;
  const content = (
    <>
      <span
        className={cn(
          'inline-flex min-w-0 items-center gap-2',
          !action.showChevron && 'justify-center'
        )}
      >
        {Icon ? (
          <Icon
            className={cn('mr-2 shrink-0', compact ? 'h-3 w-3' : 'h-4 w-4')}
            fill={action.icon === 'Play' ? 'currentColor' : 'none'}
          />
        ) : null}
        <span className='truncate'>{action.label || 'Open'}</span>
      </span>
      {action.showChevron ? (
        <ChevronRight
          className={cn(
            'shrink-0 text-ink-on-media/60',
            compact ? 'h-3 w-3' : 'h-4 w-4'
          )}
        />
      ) : null}
    </>
  );
  const className = cn(
    'inline-flex w-full min-w-0 items-center rounded-xl bg-btn-primary text-btn-primary-foreground shadow-button-inset transition-opacity duration-subtle hover:bg-btn-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-bg-page',
    action.showChevron ? 'justify-between' : 'justify-center',
    compact
      ? 'min-h-11 gap-1 px-2.5 py-2 text-2xs font-bold'
      : 'min-h-11 gap-2 px-4 py-2 text-app font-bold',
    action.disabled &&
      'cursor-not-allowed bg-on-media/12 text-on-media/45 hover:bg-btn-primary'
  );
  const buttonClassName = cn(
    'w-full',
    action.showChevron ? 'justify-between' : 'justify-center'
  );

  if (action.disabled || (!action.href && !action.onClick)) {
    return (
      <span className={className} aria-disabled={action.disabled || undefined}>
        {content}
      </span>
    );
  }

  if (action.href?.startsWith('/')) {
    return (
      <Link
        href={action.href}
        prefetch={false}
        onClick={action.onClick}
        aria-label={action.ariaLabel}
        className={className}
      >
        {content}
      </Link>
    );
  }

  if (action.href) {
    return (
      <a
        href={action.href}
        target={(action.external ?? true) ? '_blank' : undefined}
        rel={(action.external ?? true) ? 'noopener noreferrer' : undefined}
        onClick={action.onClick}
        aria-label={action.ariaLabel}
        className={className}
      >
        {content}
      </a>
    );
  }

  return (
    <Button
      type='button'
      variant='primary'
      size={compact ? 'sm' : 'md'}
      onClick={action.onClick}
      aria-label={action.ariaLabel}
      className={buttonClassName}
    >
      {content}
    </Button>
  );
}

export function ProfileMediaCard({
  eyebrow,
  title,
  subtitle,
  locationLabel,
  secondaryLocationLabel,
  imageUrl,
  imageAlt,
  fallbackVariant = 'release',
  accent = 'purple',
  ratio = 'square',
  countdown,
  datePill,
  status,
  action,
  secondaryAction,
  priority = false,
  className,
  imageClassName,
  dataTestId,
}: Readonly<ProfileMediaCardProps>) {
  const compact = ratio === 'compact';
  const landscape = ratio === 'landscape';
  const overlayActions =
    (ratio === 'portrait' || ratio === 'square') &&
    Boolean(action || secondaryAction);
  const accentClassName = ACCENT_CLASS_NAMES[accent];
  const isArtistPhoto = fallbackVariant === 'avatar';

  return (
    <article
      className={cn(
        'relative min-w-0 overflow-hidden rounded-3xl border border-subtle bg-(--profile-drawer-bg) text-left shadow-lg',
        compact && 'rounded-xl',
        className
      )}
      data-testid={dataTestId}
    >
      <div
        className={cn(
          'relative overflow-hidden bg-on-media/8',
          RATIO_CLASS_NAMES[ratio]
        )}
      >
        <ImageWithFallback
          src={imageUrl}
          alt={imageAlt}
          fill
          priority={priority}
          sizes={
            compact
              ? '112px'
              : landscape
                ? '(max-width: 767px) 100vw, 390px'
                : '(max-width: 767px) 85vw, 320px'
          }
          className={cn(
            'object-cover object-center',
            isArtistPhoto ? 'contrast-[1.02]' : 'grayscale contrast-[1.05]',
            imageClassName
          )}
          fallbackVariant={fallbackVariant}
          fallbackClassName='bg-on-media/5'
        />
        <div
          className={cn(
            'absolute inset-0',
            landscape
              ? 'bg-gradient-to-r from-bg-base via-bg-base/70 via-30% to-transparent'
              : 'bg-gradient-to-t from-bg-page/90 via-bg-page/40 via-50% to-transparent'
          )}
        />

        {datePill ? (
          <div
            className={cn(
              'absolute z-10',
              compact ? 'right-1.5 top-1.5' : 'right-4 top-4'
            )}
          >
            <DatePill datePill={datePill} compact={compact} />
          </div>
        ) : null}

        <div
          className={cn(
            'absolute inset-0 z-10 flex min-w-0 flex-col [overflow-wrap:anywhere]',
            CONTENT_CLASS_NAMES[ratio]
          )}
          data-testid={dataTestId ? `${dataTestId}-content` : undefined}
        >
          <div className={cn('space-y-1.5', compact && 'space-y-1')}>
            <span
              className={cn(
                'block font-bold text-on-media/70',
                accentClassName,
                compact
                  ? 'text-3xs leading-none tracking-[0.14em]'
                  : 'text-3xs tracking-[0.16em]'
              )}
            >
              {eyebrow}
            </span>
            <h3
              className={cn(
                'min-w-0 font-bold leading-[1.03] tracking-[-0.026em] text-(--color-text-tooltip) [overflow-wrap:anywhere]',
                compact
                  ? 'line-clamp-2 text-xs'
                  : landscape
                    ? 'line-clamp-2 text-[clamp(20px,6.1vw,25px)] [@media(max-height:760px)]:text-xl'
                    : 'line-clamp-2 text-2xl'
              )}
              data-testid={dataTestId ? `${dataTestId}-title` : undefined}
            >
              {title}
            </h3>
            {subtitle ? (
              <span
                className={cn(
                  'block line-clamp-2 min-w-0 text-on-media/80 [overflow-wrap:anywhere]',
                  compact ? 'text-3xs leading-tight' : 'text-app'
                )}
              >
                {subtitle}
              </span>
            ) : null}
            {locationLabel ? (
              <span
                className={cn(
                  'inline-flex max-w-full min-w-0 items-center gap-1.5 text-on-media/80 [overflow-wrap:anywhere]',
                  compact ? 'text-3xs' : 'text-xs'
                )}
              >
                <MapPin
                  className={cn(
                    'shrink-0',
                    compact ? 'h-2.5 w-2.5' : 'h-3 w-3'
                  )}
                />
                <span className='min-w-0 truncate'>{locationLabel}</span>
              </span>
            ) : null}
            {secondaryLocationLabel ? (
              <span
                className={cn(
                  'block min-w-0 truncate text-on-media/60 [overflow-wrap:anywhere]',
                  compact ? 'text-3xs' : 'text-xs'
                )}
              >
                {secondaryLocationLabel}
              </span>
            ) : null}
            {status ? (
              <span
                className={cn(
                  'inline-flex min-w-0 items-center gap-2 font-semibold tracking-[-0.005em] text-(--color-text-tooltip) [overflow-wrap:anywhere]',
                  compact ? 'text-3xs' : 'text-app'
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    status.tone === 'green'
                      ? 'bg-accent-green'
                      : status.tone === 'blue'
                        ? 'bg-accent-blue'
                        : status.tone === 'orange'
                          ? 'bg-accent-orange'
                          : status.tone === 'purple'
                            ? 'bg-accent-purple'
                            : 'bg-accent-pink'
                  )}
                  aria-hidden='true'
                />
                <span className='min-w-0 truncate'>{status.label}</span>
              </span>
            ) : null}
            {countdown ? (
              <CountdownGrid countdown={countdown} compact={compact} />
            ) : null}
          </div>
        </div>

        {overlayActions ? (
          <div className='absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-bg-page to-transparent px-3 pb-3 pt-10'>
            <div
              className={cn(
                'grid gap-2',
                action && secondaryAction && 'grid-cols-2'
              )}
            >
              {action ? <CardAction action={action} compact={false} /> : null}
              {secondaryAction ? (
                <CardAction action={secondaryAction} compact={false} />
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {!overlayActions && (action || secondaryAction) ? (
        <div className={cn('bg-surface-1', compact ? 'p-1.5' : 'px-3 py-3')}>
          <div
            className={cn(
              'grid gap-2',
              action && secondaryAction && !compact && 'grid-cols-2'
            )}
          >
            {action ? <CardAction action={action} compact={compact} /> : null}
            {secondaryAction ? (
              <CardAction action={secondaryAction} compact={compact} />
            ) : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}

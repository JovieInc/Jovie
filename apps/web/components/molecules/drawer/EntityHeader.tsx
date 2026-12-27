'use client';

// @coverage-via apps/web/components/molecules/drawer/EntityHeader.test.tsx
import { getAvatarArtworkRadiusClassName, getInitials } from '@jovie/ui';
import { Calendar } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import {
  STABLE_HEADER_LINE_CLAMP_CLASSNAME,
  STABLE_HEADER_TITLE_HEIGHT_CLASSNAME,
  StableHeaderChipRail,
  type StableHeaderLineCount,
  StableHeaderTextSlot,
} from '@/components/atoms/StableHeaderSlots';
import { VerifiedBadge } from '@/components/atoms/VerifiedBadge';
import { Tooltip } from '@/components/shell/Tooltip';
import { cn } from '@/lib/utils';
import { DrawerMediaThumb } from './DrawerMediaThumb';

/**
 * EntityHeader — the ONE right-rail identity header shared by every entity
 * inspector (releases/songs, people/contacts/fans, events, DSP connections).
 *
 * Founder principle (Tim, 2026-09-25): every rail opens with a 56px
 * thumbnail, ONE dominant title (the only 100%-strength text in the rail),
 * one quiet details line, a status GLYPH (icon only — the state name lives
 * in the tooltip + aria-label, never as visible text), and a trailing
 * actions slot. Detail rows below this header are the compressed tail —
 * they must never repeat a fact this header already states.
 *
 * JOV-6842: single owner of rail header anatomy. EntityHeaderCard,
 * DrawerHeader, AudienceMemberHeader, and ContactDetailHeader call sites are
 * folded onto it; the retired files are removed by the follow-up deletion PR.
 * `layout='chrome'` = utility title bar; variants fail CI (JOV-6777).
 */

export const ENTITY_HEADER_THUMBNAIL_SIZE_PX = 56;

export type EntityHeaderThumbnailVariant =
  | 'artwork'
  | 'person'
  | 'company'
  | 'event'
  | 'connection';

export interface EntityHeaderThumbnailProps {
  /** Semantic identity: circular people, complete square artwork, calendar events. */
  readonly variant: EntityHeaderThumbnailVariant;
  readonly src?: string | null;
  /** Empty alt explicitly makes the media decorative beside a visible title. */
  readonly alt?: string;
  readonly name?: string;
  /** Density belongs to the consumer; semantics and fallback belong here. */
  readonly size?: number;
  readonly priority?: boolean;
  /** Responsive image `sizes` hint; defaults to the rendered `size`. */
  readonly sizes?: string;
  /** Only a source-backed Jovie profile verification flag; never connection status. */
  readonly verified?: boolean;
  readonly eventDate?: string | null;
  readonly icon?: ReactNode;
  readonly className?: string;
  readonly 'data-testid'?: string;
}

function eventDateStamp(value?: string | null) {
  if (!value) return null;
  const date = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value
  );
  if (Number.isNaN(date.getTime())) return null;
  return {
    month: date
      .toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
      .toUpperCase(),
    day: date.toLocaleString('en-US', { day: 'numeric', timeZone: 'UTC' }),
  };
}

/** One identity/media treatment, independent of the surrounding card anatomy. */
export function EntityHeaderThumbnail({
  variant,
  src,
  alt,
  name,
  size = ENTITY_HEADER_THUMBNAIL_SIZE_PX,
  priority = false,
  sizes,
  verified = false,
  eventDate,
  icon,
  className,
  'data-testid': testId,
}: EntityHeaderThumbnailProps) {
  const label = alt ?? name ?? '';
  const stamp = variant === 'event' ? eventDateStamp(eventDate) : null;
  const circular = variant === 'person' || variant === 'connection';
  const shape = circular
    ? 'rounded-full'
    : getAvatarArtworkRadiusClassName(size);

  return (
    <div
      data-testid={testId}
      data-entity-header-thumbnail-variant={variant}
      className={cn(
        'relative shrink-0',
        size === 56 && 'size-14',
        shape,
        className
      )}
      style={{ width: size, height: size }}
    >
      {variant === 'person' || variant === 'company' ? (
        <DrawerMediaThumb
          src={src}
          alt={label}
          dimension={size}
          sizes={sizes ?? `${size}px`}
          sizeClassName='h-full w-full'
          className={shape}
          imageClassName={shape}
          priority={priority}
          fallback={
            <span className='text-sm font-semibold tracking-tight text-secondary-token'>
              {getInitials(name ?? '')}
            </span>
          }
        />
      ) : variant === 'artwork' ? (
        <ReleaseArtworkThumb src={src} alt={label} size={size} />
      ) : (
        <div
          role='img'
          aria-label={label || undefined}
          aria-hidden={label ? undefined : true}
          className={cn(
            'flex h-full w-full flex-col items-center justify-center bg-surface-2 text-secondary-token',
            shape
          )}
        >
          {variant === 'connection' ? (
            icon
          ) : stamp ? (
            <>
              <span className='text-3xs font-semibold leading-none'>
                {stamp.month}
              </span>
              <span
                className={cn(
                  'font-semibold leading-none tabular-nums',
                  size >= 48 ? 'text-xl' : 'text-xs'
                )}
              >
                {stamp.day}
              </span>
            </>
          ) : (
            <Calendar className='h-5 w-5' aria-hidden='true' />
          )}
        </div>
      )}
      {(variant === 'person' || variant === 'company') && verified ? (
        <span className='absolute -bottom-0.5 -right-0.5'>
          <VerifiedBadge size={size >= 64 ? 'lg' : 'sm'} />
        </span>
      ) : null}
    </div>
  );
}

export type EntityHeaderStatusTone =
  | 'neutral'
  | 'positive'
  | 'warning'
  | 'danger';

export interface EntityHeaderStatusGlyphProps {
  /** Icon component only — the state name is never rendered as visible text. */
  readonly icon: ComponentType<{
    readonly className?: string;
    readonly 'aria-hidden'?: boolean;
  }>;
  /** State name — surfaced via tooltip (hover) and aria-label (assistive tech). */
  readonly label: string;
  readonly tone?: EntityHeaderStatusTone;
  readonly className?: string;
}

const STATUS_GLYPH_TONE_CLASSNAME: Record<EntityHeaderStatusTone, string> = {
  neutral: 'text-tertiary-token',
  positive: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
};

/**
 * Icon-only status indicator — the state name lives in tooltip + aria-label,
 * never visible text. Each state needs a distinct icon, not just a tint.
 */
export function EntityHeaderStatusGlyph({
  icon: StatusIcon,
  label,
  tone = 'neutral',
  className,
}: EntityHeaderStatusGlyphProps) {
  return (
    <Tooltip label={label}>
      <span
        role='img'
        aria-label={label}
        data-testid='entity-header-status-glyph'
        className={cn(
          'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full',
          STATUS_GLYPH_TONE_CLASSNAME[tone],
          className
        )}
      >
        <StatusIcon className='h-3.5 w-3.5' aria-hidden={true} />
      </span>
    </Tooltip>
  );
}

export type EntityHeaderMetaOverflow = 'wrap' | 'scroll';

/**
 * `inline` = compact flow; `grid` = media | identity centred on the media,
 * with actions in the title row and optional metadata below the identity;
 * `chrome` = utility title bar (title left, actions right).
 */
export type EntityHeaderLayout = 'inline' | 'grid' | 'chrome';

export interface EntityHeaderProps {
  /** Identity media slot — EntityHeaderThumbnail, avatar, artwork, etc. */
  readonly thumbnail?: ReactNode;
  /** Optional small label above the title */
  readonly eyebrow?: ReactNode;
  /** The only 100%-strength text in the rail. */
  readonly title: ReactNode;
  /** One quiet line, e.g. "Tim White · Single" or "Maya Vale · DSP". */
  readonly subtitle?: ReactNode;
  /** Icon-only state indicator — pass an `EntityHeaderStatusGlyph`. */
  readonly statusGlyph?: ReactNode;
  /** Optional badge rendered inline after the title (e.g. verified icon) */
  readonly badge?: ReactNode;
  /** Optional tertiary metadata block rendered beneath subtitle */
  readonly meta?: ReactNode;
  /** Trailing actions slot (overflow menu, header actions, close button). */
  readonly actions?: ReactNode;
  /** Optional footer rendered below the meta block */
  readonly footer?: ReactNode;
  readonly layout?: EntityHeaderLayout;
  /** Reserve slots so entity selection changes do not resize the header. */
  readonly stableLayout?: boolean;
  /** Max title/subtitle lines; stable layouts reserve this line count. */
  readonly titleLineClamp?: StableHeaderLineCount;
  readonly subtitleLineClamp?: StableHeaderLineCount;
  /** Reserve the subtitle/meta/footer row even when empty. */
  readonly reserveEyebrowSlot?: boolean;
  readonly reserveSubtitleSlot?: boolean;
  readonly reserveMetaSlot?: boolean;
  readonly reserveFooterSlot?: boolean;
  /** Metadata can either wrap or stay in a one-line horizontal rail. */
  readonly metaOverflow?: EntityHeaderMetaOverflow;
  readonly className?: string;
  readonly bodyClassName?: string;
  readonly titleClassName?: string;
  readonly subtitleClassName?: string;
  readonly metaClassName?: string;
  readonly footerClassName?: string;
  readonly 'data-testid'?: string;
}

/** The shared right-rail header — see module doc for the founder contract. */
export function EntityHeader({
  thumbnail,
  eyebrow,
  title,
  subtitle,
  statusGlyph,
  badge,
  meta,
  actions,
  footer,
  layout = 'inline',
  stableLayout = false,
  titleLineClamp,
  subtitleLineClamp,
  reserveEyebrowSlot,
  reserveSubtitleSlot,
  reserveMetaSlot,
  reserveFooterSlot,
  metaOverflow,
  className,
  bodyClassName,
  titleClassName,
  subtitleClassName,
  metaClassName,
  footerClassName,
  'data-testid': testId = 'entity-header',
}: EntityHeaderProps) {
  if (layout === 'chrome') {
    return (
      <div
        className={cn(
          'flex min-h-10 shrink-0 items-center justify-between gap-3 px-3 py-1.5',
          className
        )}
        data-layout='chrome'
        data-testid={testId}
      >
        <div className='min-w-0 flex-1'>
          {typeof title === 'string' ? (
            <p className='truncate text-xs font-semibold tracking-[-0.012em] text-primary-token'>
              {title}
            </p>
          ) : (
            (title ?? <div aria-hidden='true' className='h-4' />)
          )}
        </div>
        {actions && <div className='flex items-center gap-1'>{actions}</div>}
      </div>
    );
  }

  const resolvedTitleLineClamp =
    titleLineClamp ?? (stableLayout ? 1 : undefined);
  const shouldReserveEyebrow = reserveEyebrowSlot ?? false;
  const shouldReserveSubtitle = reserveSubtitleSlot ?? stableLayout;
  const shouldReserveMeta = reserveMetaSlot ?? stableLayout;
  const shouldReserveFooter = reserveFooterSlot ?? false;
  const resolvedSubtitleLineClamp =
    subtitleLineClamp ?? (shouldReserveSubtitle ? 1 : undefined);
  const resolvedMetaOverflow: EntityHeaderMetaOverflow =
    metaOverflow ?? (stableLayout ? 'scroll' : 'wrap');

  const isGrid = layout === 'grid';

  const identityContent = (
    <>
      {eyebrow || shouldReserveEyebrow ? (
        <StableHeaderTextSlot
          reserve={shouldReserveEyebrow}
          lineCount={1}
          size='xs'
          className='text-3xs font-caption leading-none tracking-[0.03em] text-tertiary-token'
        >
          {eyebrow}
        </StableHeaderTextSlot>
      ) : null}
      <div
        className={cn('flex gap-1', isGrid ? 'items-center' : 'items-start')}
      >
        <h2
          title={typeof title === 'string' ? title : undefined}
          data-testid='entity-header-title'
          className={cn(
            'min-w-0 flex-1 text-sm font-semibold leading-[18px] tracking-[-0.015em] text-primary-token',
            resolvedTitleLineClamp === 2
              ? STABLE_HEADER_LINE_CLAMP_CLASSNAME[2]
              : 'truncate',
            stableLayout &&
              resolvedTitleLineClamp &&
              !(isGrid && resolvedTitleLineClamp === 1) &&
              STABLE_HEADER_TITLE_HEIGHT_CLASSNAME[resolvedTitleLineClamp],
            titleClassName
          )}
        >
          {title}
        </h2>
        {badge}
        {isGrid && actions ? (
          <div
            className='flex h-0 shrink-0 items-center'
            data-entity-header-actions
          >
            {actions}
          </div>
        ) : null}
      </div>
      {subtitle || statusGlyph || shouldReserveSubtitle ? (
        <StableHeaderTextSlot
          reserve={shouldReserveSubtitle}
          lineCount={resolvedSubtitleLineClamp}
          size='xs'
          className={cn(
            'text-xs leading-4 tracking-[-0.005em] text-secondary-token',
            subtitleClassName
          )}
          testId='entity-header-details-row'
        >
          {statusGlyph ? (
            <span className='flex min-w-0 items-center gap-1.5'>
              {subtitle && <span className='min-w-0 truncate'>{subtitle}</span>}
              {statusGlyph}
            </span>
          ) : (
            subtitle
          )}
        </StableHeaderTextSlot>
      ) : null}
    </>
  );

  const metadataContent = (
    <>
      {meta || shouldReserveMeta ? (
        resolvedMetaOverflow === 'scroll' ? (
          <StableHeaderChipRail
            reserve={shouldReserveMeta}
            className={cn('pt-0.5', metaClassName)}
            testId='entity-header-meta-slot'
          >
            {meta}
          </StableHeaderChipRail>
        ) : (
          <div
            aria-hidden={meta ? undefined : true}
            className={cn(
              'flex min-h-6 flex-wrap items-center gap-1 pt-0.5',
              !meta && 'invisible',
              metaClassName
            )}
            data-testid='entity-header-meta-slot'
          >
            {meta ?? ' '}
          </div>
        )
      ) : null}
      {footer || shouldReserveFooter ? (
        <div
          aria-hidden={footer ? undefined : true}
          className={cn(
            'min-h-7 pt-1',
            !footer && 'invisible',
            footerClassName
          )}
        >
          {footer ?? ' '}
        </div>
      ) : null}
    </>
  );

  if (layout === 'grid') {
    return (
      <div
        className={cn(
          'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2',
          className
        )}
        data-layout='grid'
        data-testid={testId}
      >
        {thumbnail ? (
          <div className='col-start-1 row-start-1' data-entity-header-image>
            {thumbnail}
          </div>
        ) : null}
        {/* The third grid track remains empty; identity spans it to the edge. */}
        <div
          className={cn(
            'col-span-2 col-start-2 row-start-1 min-w-0 space-y-0.5',
            bodyClassName
          )}
          data-entity-header-identity
        >
          {identityContent}
        </div>
        {meta || shouldReserveMeta || footer || shouldReserveFooter ? (
          <div
            className='col-span-2 col-start-2 row-start-2 min-w-0'
            data-entity-header-metadata
          >
            {metadataContent}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={cn('relative flex items-start gap-3', className)}
      data-layout='inline'
      data-testid={testId}
    >
      {actions ? (
        <div className='absolute right-0 top-0' data-entity-header-actions>
          {actions}
        </div>
      ) : null}
      {thumbnail ?? null}
      <div className={cn('min-w-0 flex-1 space-y-1', bodyClassName)}>
        {identityContent}
        {metadataContent}
      </div>
    </div>
  );
}

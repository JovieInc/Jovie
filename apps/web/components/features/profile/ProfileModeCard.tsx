import Link from 'next/link';
import type { MouseEvent, ReactNode } from 'react';
import type { ProfileCardAccentAssignment } from '@/lib/profile/mode-card-accent';
import { cn } from '@/lib/utils';

/**
 * Public-profile mode card (Pen D14lo6 Listen, NdEbB Events, GTSIc Stay
 * close, QZvG7 Payments). A neutral ink card whose background carries exactly
 * one rotating accent (`profile-mode-card` in design-system.css), assigned by
 * `lib/profile/mode-card-accent.ts`. The default layout puts the eyebrow at
 * the top, the subject anchored to the bottom, and a reserved minimum height
 * so state swaps never shift the page. The `lead` layout (featured release,
 * JOV-17936) opens with the full-width media, then the eyebrow, title and
 * controls on the media's left edge, and sizes to its content.
 */
export interface ProfileModeCardProps {
  readonly accent: ProfileCardAccentAssignment;
  /** Short neutral label at the top of the card (e.g. "Events"). */
  readonly eyebrow: string;
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  /**
   * Optional media (artwork). Centered between the eyebrow and the subject by
   * default; first and full width in the `lead` layout.
   */
  readonly media?: ReactNode;
  readonly layout?: 'default' | 'lead';
  /** Controls and CTAs, rendered under the title and description. */
  readonly children?: ReactNode;
  /** Right side of the eyebrow row (e.g. a quiet dismiss control). */
  readonly eyebrowAside?: ReactNode;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly dataTestId?: string;
}

export function ProfileModeCard({
  accent,
  eyebrow,
  title,
  description,
  media,
  layout = 'default',
  children,
  eyebrowAside,
  ariaLabel,
  className,
  dataTestId,
}: Readonly<ProfileModeCardProps>) {
  const isLead = layout === 'lead';
  const eyebrowRow = (
    <div
      className='flex min-h-6 items-center justify-between gap-2'
      data-slot='eyebrow'
    >
      <span className='block min-w-0 truncate text-app leading-5 text-(--profile-mode-card-muted)'>
        {eyebrow}
      </span>
      {eyebrowAside}
    </div>
  );

  return (
    <section
      aria-label={ariaLabel ?? eyebrow}
      className={cn('profile-mode-card flex flex-col p-4', className)}
      data-accent={accent.accent}
      data-accent-strength={accent.strength}
      data-layout={layout}
      data-testid={dataTestId}
    >
      {isLead && media ? (
        <div className='mb-4 min-w-0' data-slot='media'>
          {media}
        </div>
      ) : null}

      {eyebrowRow}

      {!isLead && media ? (
        <div className='mt-2 flex justify-center' data-slot='media'>
          {media}
        </div>
      ) : null}

      <div
        className={cn(
          'flex min-w-0 flex-col',
          isLead ? 'pt-1' : 'mt-auto pt-3'
        )}
        data-slot='body'
      >
        {title ? (
          <h2
            className='min-w-0 truncate text-2xl font-normal leading-8 tracking-tight text-(--profile-mode-card-fg)'
            title={typeof title === 'string' ? title : undefined}
          >
            {title}
          </h2>
        ) : null}
        {description ? (
          <p className='mt-1 min-w-0 text-mid leading-6 text-(--profile-mode-card-muted)'>
            {description}
          </p>
        ) : null}
        {children ? <div className='mt-2 min-w-0'>{children}</div> : null}
      </div>
    </section>
  );
}

type ProfileModeCardActionProps = Readonly<{
  children: ReactNode;
  href: string;
  external?: boolean;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  ariaLabel?: string;
  dataTestId?: string;
}>;

const ACTION_HIT_CLASS_NAME =
  'group flex h-11 w-full touch-manipulation items-center focus-visible:outline-none';
const ACTION_FACE_CLASS_NAME =
  'flex h-7 w-full items-center justify-center gap-1.5 rounded-full bg-(--profile-mode-card-cta-bg) px-4 text-mid font-medium leading-none text-(--profile-mode-card-cta-fg) transition-opacity duration-subtle group-hover:opacity-90 group-focus-visible:ring-2 group-focus-visible:ring-focus group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-transparent';

/**
 * The card's primary CTA: a neutral high-contrast pill link. The visual face
 * is 28px; the full-width hit area is 44px. Form submits stay with the flow
 * that owns the form.
 */
export function ProfileModeCardAction({
  children,
  href,
  external,
  onClick,
  ariaLabel,
  dataTestId,
}: ProfileModeCardActionProps) {
  const face = <span className={ACTION_FACE_CLASS_NAME}>{children}</span>;

  if (href.startsWith('/')) {
    return (
      <Link
        href={href}
        prefetch={false}
        onClick={onClick}
        aria-label={ariaLabel}
        className={ACTION_HIT_CLASS_NAME}
        data-testid={dataTestId}
      >
        {face}
      </Link>
    );
  }

  return (
    <a
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noopener noreferrer' : undefined}
      onClick={onClick}
      aria-label={ariaLabel}
      className={ACTION_HIT_CLASS_NAME}
      data-testid={dataTestId}
    >
      {face}
    </a>
  );
}

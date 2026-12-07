'use client';

// @coverage-via apps/web/tests/unit/EmptyState.test.tsx

import { Button, type ButtonProps, Kbd } from '@jovie/ui';
import { JovieO } from '@jovie/ui/brand';
import Link from 'next/link';
import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Canonical empty-state primitive (GH-12638).
 *
 * Contract:
 * - Lucide (or any) greyscale icon in a quiet surface chip
 * - Title Case heading
 * - One supporting sentence
 * - One primary CTA (button or link) — required for product empty states
 * - Optional secondary text link (not a second filled button)
 *
 * Prefer this over bespoke *EmptyState components. Domain-specific multi-step
 * flows (Bandsintown connect, multi-card inbox starters) may still own their
 * own surface, but simple hierarchy empty states must compose this primitive.
 */

type EmptyStateVariant = 'default' | 'search' | 'error' | 'permission';

type PrimaryAction =
  | {
      label: string;
      onClick: () => void;
      variant?: ButtonProps['variant'];
      ariaLabel?: string;
      disabled?: boolean;
      /** Keyboard shortcut to display (e.g., "N then I" or "Ctrl+N") */
      shortcut?: string;
    }
  | {
      label: string;
      href: string;
      target?: React.HTMLAttributeAnchorTarget;
      rel?: string;
      variant?: ButtonProps['variant'];
      ariaLabel?: string;
      prefetch?: boolean;
      disabled?: boolean;
      /** Keyboard shortcut to display (e.g., "N then I" or "Ctrl+N") */
      shortcut?: string;
    };

type SecondaryAction =
  | {
      label: string;
      href: string;
      target?: React.HTMLAttributeAnchorTarget;
      rel?: string;
      ariaLabel?: string;
      prefetch?: boolean;
    }
  | {
      label: string;
      onClick: () => void;
      ariaLabel?: string;
    };

interface EmptyStateBaseProps {
  readonly icon?: React.ReactNode;
  readonly heading: string;
  /** Heading level, so the empty state fits the page outline (default 3). */
  readonly headingLevel?: 2 | 3 | 4;
  readonly description?: string;
  readonly variant?: EmptyStateVariant;
  /** Button size - use 'sm' for less padding */
  readonly size?: 'default' | 'sm';
  /**
   * Presentation tuned for empty workspaces that own the remaining canvas.
   * Keeps the canonical anatomy while strengthening type hierarchy and
   * removing spacing reserved for actions when none are present.
   * Quiet uses the home empty-state anatomy: one centered body-text line and
   * at most one structured action, without an icon, card, or supporting copy.
   */
  readonly presentation?: 'default' | 'workspace' | 'quiet';
  /**
   * First-use texture for workspace states that own the remaining canvas
   * (Pen empty-state audit, JOV-16961): a quiet field of repeated Jovie O
   * marks behind the content, faded toward the edges by a mask so the
   * texture never competes with the heading or the action. Opt-in for true
   * first-use/zero states only — no-results, errors and filters stay plain.
   */
  readonly backdrop?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

type EmptyStateActionProps =
  | {
      readonly action?: PrimaryAction;
      readonly actionSlot?: never;
    }
  | {
      readonly action?: never;
      /**
       * A domain-owned CTA that cannot be represented by the standard action
       * contract (for example, a consent-aware notification trigger).
       */
      readonly actionSlot?: React.ReactNode;
    };

export type EmptyStateProps = EmptyStateBaseProps &
  EmptyStateActionProps & {
    readonly secondaryAction?: SecondaryAction;
  };

const variantStyles: Record<
  EmptyStateVariant,
  {
    iconWrapper: string;
    heading: string;
    descriptionClassName: string;
  }
> = {
  default: {
    iconWrapper: 'text-tertiary-token',
    heading: 'text-secondary-token',
    descriptionClassName: 'text-secondary-token',
  },
  search: {
    iconWrapper: 'text-tertiary-token',
    heading: 'text-secondary-token',
    descriptionClassName: 'text-secondary-token',
  },
  error: {
    iconWrapper: 'text-error',
    heading: 'text-secondary-token',
    descriptionClassName: 'text-secondary-token',
  },
  permission: {
    iconWrapper: 'text-tertiary-token',
    heading: 'text-secondary-token',
    descriptionClassName: 'text-secondary-token',
  },
};

/**
 * Parses a shortcut string like "N then I" or "Ctrl+N" into displayable parts
 */
/** Mark count in the first-use backdrop field (an 8 x 3 weave). */
const EMPTY_STATE_BACKDROP_MARKS = 24;

/** Stable keys for the decorative marks; the field never reorders. */
const EMPTY_STATE_BACKDROP_KEYS = Array.from(
  { length: EMPTY_STATE_BACKDROP_MARKS },
  (_, index) => `mark-${index}`
);

/**
 * The backdrop's luminance falloff: full strength behind the focal point,
 * dying out toward the edges so the texture stays behind the copy.
 */
const EMPTY_STATE_BACKDROP_MASK =
  'radial-gradient(ellipse at center, black 30%, transparent 72%)';

/**
 * Parses a shortcut string like "N then I" or "Ctrl+N" into displayable parts
 */
function parseShortcut(shortcut: string): React.ReactNode {
  // Handle "X then Y" format
  if (shortcut.includes(' then ')) {
    const parts = shortcut.split(' then ');
    return (
      <span className='ml-2 inline-flex items-center gap-1'>
        <Kbd>{parts[0]}</Kbd>
        <span className='text-3xs text-(--color-btn-primary-fg)/60'>
          {' '}
          then{' '}
        </span>
        <Kbd>{parts[1]}</Kbd>
      </span>
    );
  }
  // Handle simple shortcut like "Ctrl+N"
  return (
    <span className='ml-2'>
      <Kbd>{shortcut}</Kbd>
    </span>
  );
}

export function EmptyState({
  icon,
  heading,
  headingLevel = 3,
  description,
  action,
  actionSlot,
  secondaryAction,
  variant = 'default',
  size = 'sm',
  presentation = 'default',
  backdrop = false,
  className,
  testId,
}: EmptyStateProps) {
  const headingId = React.useId();
  const descriptionId = React.useId();
  const styles = variantStyles[variant] ?? variantStyles.default;
  const buttonSize = size === 'sm' ? 'sm' : 'default';
  const hasActions =
    presentation === 'quiet'
      ? Boolean(action)
      : Boolean(actionSlot || action || secondaryAction);
  const isWorkspacePresentation = presentation === 'workspace';
  // The texture only exists where a workspace owns the whole canvas; the
  // layer is positioned and inert, so it can never shift the content.
  const showBackdrop = isWorkspacePresentation && backdrop === true;

  const renderPrimaryAction = (): React.ReactNode => {
    if (!action) return null;

    // The rendered shortcut keycaps are visible text; the accessible name
    // must include them (label-content-name-mismatch) — "N then I" reads
    // exactly as the keycap sequence displays.
    const buttonAriaLabel =
      action.ariaLabel ??
      (action.shortcut ? `${action.label} ${action.shortcut}` : action.label);
    const buttonContent = (
      <>
        {action.label}
        {action.shortcut ? ' ' : null}
        {action.shortcut && parseShortcut(action.shortcut)}
      </>
    );

    if ('href' in action) {
      if (action.disabled) {
        return (
          <Button
            variant={action.variant ?? 'primary'}
            size={buttonSize}
            disabled
            aria-label={buttonAriaLabel}
          >
            {buttonContent}
          </Button>
        );
      }

      return (
        <Button asChild variant={action.variant ?? 'primary'} size={buttonSize}>
          <Link
            href={action.href}
            prefetch={action.prefetch ?? false}
            target={action.target}
            rel={action.rel}
            aria-label={buttonAriaLabel}
          >
            {buttonContent}
          </Link>
        </Button>
      );
    }

    return (
      <Button
        variant={action.variant ?? 'primary'}
        size={buttonSize}
        onClick={action.onClick}
        disabled={action.disabled}
        aria-label={buttonAriaLabel}
      >
        {buttonContent}
      </Button>
    );
  };

  const renderSecondaryAction = (): React.ReactNode => {
    if (!secondaryAction) return null;

    // Secondary is always a quiet text link (not a second filled button).
    if ('href' in secondaryAction) {
      return (
        <Button asChild variant='link' size={buttonSize}>
          <Link
            href={secondaryAction.href}
            prefetch={secondaryAction.prefetch ?? false}
            target={secondaryAction.target}
            rel={secondaryAction.rel}
            aria-label={secondaryAction.ariaLabel ?? secondaryAction.label}
          >
            {secondaryAction.label}
          </Link>
        </Button>
      );
    }

    return (
      <Button
        variant='link'
        size={buttonSize}
        onClick={secondaryAction.onClick}
        aria-label={secondaryAction.ariaLabel ?? secondaryAction.label}
      >
        {secondaryAction.label}
      </Button>
    );
  };

  // Quiet work surfaces share the home state's single-line anatomy.
  const isQuiet = presentation === 'quiet';
  const Heading = isQuiet ? 'p' : (`h${headingLevel}` as 'h2' | 'h3' | 'h4');

  const content = (
    <>
      {!isQuiet && icon && (
        <div className={cn('mb-3', styles.iconWrapper)} aria-hidden='true'>
          {icon}
        </div>
      )}

      <Heading
        id={headingId}
        className={cn(
          'mb-1 text-app font-caption',
          styles.heading,
          isWorkspacePresentation &&
            'mb-2 text-sm font-semibold tracking-tight text-primary-token'
        )}
      >
        {heading}
      </Heading>

      {!isQuiet && description && (
        <p
          id={descriptionId}
          className={cn(
            'mb-5 max-w-sm text-app leading-[1.45]',
            styles.descriptionClassName,
            isWorkspacePresentation &&
              cn('max-w-md text-xs text-secondary-token', !hasActions && 'mb-0')
          )}
        >
          {description}
        </p>
      )}

      {hasActions && (
        <div
          className={cn(
            'flex max-w-full flex-col gap-2 sm:flex-row sm:gap-3',
            isWorkspacePresentation ? 'items-start' : 'items-center'
          )}
        >
          {!isQuiet && actionSlot}
          {renderPrimaryAction()}
          {!isQuiet && renderSecondaryAction()}
        </div>
      )}
    </>
  );

  return (
    <output
      aria-labelledby={headingId}
      aria-describedby={!isQuiet && description ? descriptionId : undefined}
      data-content-state={variant === 'error' ? 'error' : 'empty'}
      data-empty-state-presentation={presentation}
      data-testid={testId}
      className={cn(
        'flex flex-1 flex-col items-center justify-center px-3 py-10 text-center',
        isWorkspacePresentation && 'px-6 py-16',
        showBackdrop && 'relative overflow-hidden',
        className
      )}
    >
      {showBackdrop ? (
        <div
          aria-hidden='true'
          data-empty-state-backdrop='jovie-o'
          className='pointer-events-none absolute inset-0 flex flex-wrap content-center items-center justify-center gap-8 overflow-hidden text-tertiary-token opacity-5'
          style={{
            maskImage: EMPTY_STATE_BACKDROP_MASK,
            WebkitMaskImage: EMPTY_STATE_BACKDROP_MASK,
          }}
        >
          {Array.from({ length: EMPTY_STATE_BACKDROP_MARKS }, (_, index) => (
            <JovieO key={EMPTY_STATE_BACKDROP_KEYS[index]} size={28} still />
          ))}
        </div>
      ) : null}
      {isWorkspacePresentation ? (
        <div
          data-empty-state-content='workspace'
          className={cn(
            'w-full max-w-md text-left',
            showBackdrop && 'relative'
          )}
        >
          {content}
        </div>
      ) : (
        content
      )}
    </output>
  );
}

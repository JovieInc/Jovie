import { cn } from '@jovie/ui/lib/utils';
import { cva } from 'class-variance-authority';
import * as React from 'react';
import type { BadgeSize, BadgeTone, BadgeVariant } from '../lib/badge-contract';
import {
  BADGE_SHARED_GEOMETRY_CLASS,
  BADGE_SIZE_GEOMETRY,
} from '../lib/badge-geometry-contract';
import type {
  DesignSystemPrimitiveClassName,
  DesignSystemPrimitiveVariant,
} from '../lib/design-system-primitive-props';

const badgeVariants = cva(BADGE_SHARED_GEOMETRY_CLASS, {
  variants: {
    variant: {
      default:
        'border-(--color-border-strong) bg-(--color-bg-primary) text-(--linear-text-primary)',
      secondary:
        'border-(--color-border-strong) bg-(--color-bg-primary) text-(--linear-text-tertiary)',
      destructive: 'border-error/20 bg-(--color-error-subtle) text-error-text',
      outline:
        'border-(--color-border-default) bg-transparent text-(--linear-text-secondary)',
      success:
        'border-success/20 bg-(--color-success-subtle) text-success-text',
      warning:
        'border-warning/20 bg-(--color-warning-subtle) text-warning-text',
      'permission-restricted':
        'border-(--state-permission-border) bg-(--state-permission-bg) text-(--state-permission-fg)',
      // Backwards-compat aliases
      primary:
        'border-(--color-border-strong) bg-(--color-bg-primary) text-(--linear-text-primary)',
      error: 'border-error/20 bg-(--color-error-subtle) text-error-text',
    },
    size: BADGE_SIZE_GEOMETRY,
    tone: {
      neutral: 'border-subtle bg-surface-1 text-tertiary-token',
      info: 'border-info/20 bg-surface-1 text-(--color-accent-blue-text) dark:text-info',
      success: 'border-success/20 bg-surface-1 text-success-text',
      accent: 'border-accent/20 bg-surface-1 text-accent-text',
      warning: 'border-warning/20 bg-surface-1 text-warning-text',
      error: 'border-error/20 bg-surface-1 text-error-text',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'md',
  },
});

export type BadgeProps<
  TVariant extends string | undefined = BadgeVariant | undefined,
  TSize extends string | undefined = BadgeSize | undefined,
  TTone extends string | undefined = BadgeTone | undefined,
  TClass extends string | undefined = string | undefined,
> = Omit<React.HTMLAttributes<HTMLSpanElement>, 'className'> & {
  readonly variant?: DesignSystemPrimitiveVariant<
    TVariant,
    BadgeVariant,
    'Badge variant'
  >;
  readonly size?: DesignSystemPrimitiveVariant<TSize, BadgeSize, 'Badge size'>;
  readonly tone?: DesignSystemPrimitiveVariant<TTone, BadgeTone, 'Badge tone'>;
  readonly className?: DesignSystemPrimitiveClassName<TClass>;
};

function BadgeRender<
  const TVariant extends BadgeVariant | undefined = undefined,
  const TSize extends BadgeSize | undefined = undefined,
  const TTone extends BadgeTone | undefined = undefined,
  const TClass extends string | undefined = undefined,
>(
  {
    className,
    variant,
    size,
    tone,
    ...props
  }: BadgeProps<TVariant, TSize, TTone, TClass>,
  ref: React.ForwardedRef<HTMLSpanElement>
) {
  const dataState =
    variant === 'permission-restricted' ? 'permission-restricted' : undefined;

  return (
    <span
      ref={ref}
      data-size={size ?? 'md'}
      data-state={dataState}
      data-tone={tone ?? undefined}
      data-variant={variant ?? 'default'}
      className={cn(badgeVariants({ variant, size, tone }), className)}
      {...props}
    />
  );
}

const BadgeForward = React.forwardRef(BadgeRender);
BadgeForward.displayName = 'Badge';

const Badge = BadgeForward as <
  const TVariant extends BadgeVariant | undefined = undefined,
  const TSize extends BadgeSize | undefined = undefined,
  const TTone extends BadgeTone | undefined = undefined,
  const TClass extends string | undefined = undefined,
>(
  props: BadgeProps<TVariant, TSize, TTone, TClass> &
    React.RefAttributes<HTMLSpanElement>
) => React.ReactElement | null;

export type { BadgeSize, BadgeTone, BadgeVariant };
export { Badge, badgeVariants };

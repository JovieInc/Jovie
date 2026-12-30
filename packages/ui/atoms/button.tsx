'use client';

import { cn } from '@jovie/ui/lib/utils';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import * as React from 'react';
import type {
  ButtonPrimitiveClassName,
  ButtonPrimitiveSizeProp,
  ButtonPrimitiveVariantProp,
} from '../lib/design-system-primitive-props';
import { ButtonMorph } from './button.morph';
import {
  ACTION_BUTTON_MIN_HEIGHT_CLASSNAME,
  BUTTON_SIZE_NAMES,
  BUTTON_VARIANT_NAMES,
  type ButtonActionState,
  type ButtonSize,
  type ButtonSizeInput,
  type ButtonStateLabels,
  type ButtonVariant,
  type ButtonVariantInput,
  normalizeButtonSizeContract,
  normalizeButtonVariantContract,
  resolveButtonPenMaster,
} from './button-contract';
import { warnDeprecatedButtonValue } from './button-deprecations';
import { Spinner } from './spinner';

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border border-btn-primary bg-btn-primary text-btn-primary-foreground shadow-button-inset hover:border-(--color-btn-primary-hover) hover:bg-(--color-btn-primary-hover)',
  secondary:
    'border-0 bg-btn-secondary text-btn-secondary-foreground shadow-none hover:bg-(--color-btn-secondary-hover)',
  tertiary:
    'border border-transparent bg-transparent text-secondary-token shadow-none hover:bg-interactive-hover hover:text-primary-token active:bg-interactive-active',
  ghost:
    'border border-transparent bg-transparent text-tertiary-token shadow-none hover:bg-interactive-hover hover:text-primary-token active:bg-interactive-active',
  link: 'h-auto border-0 bg-transparent p-0 text-primary underline-offset-4 shadow-none hover:underline',
  // Glass family: shared frosted material (IconButton projects through these).
  frosted:
    'border border-subtle bg-icon-button-frosted text-primary-token shadow-none backdrop-blur-sm hover:bg-icon-button-frosted-hover',
  'frosted-ghost':
    'border border-transparent bg-transparent text-tertiary-token shadow-none backdrop-blur-sm hover:bg-interactive-hover hover:text-primary-token active:bg-interactive-active',
  'frosted-outline':
    'border border-subtle bg-transparent text-secondary-token shadow-none backdrop-blur-sm hover:bg-icon-button-frosted hover:text-primary-token',
};

// 44px minimum hit target for icon buttons below 44px (WCAG 2.5.5 / Apple HIG),
// rendered as an invisible pseudo-element so layout stays compact.
const ICON_HIT_TARGET_44 =
  'before:absolute before:left-1/2 before:top-1/2 before:h-11 before:w-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""]';

// Each legacy text size name is a compatibility alias for the founder-selected
// 32px minimum face, with one typography/padding contract and a 44px minimum
// hit target. Auto height preserves native text growth; the target grows with it.
const TEXT_HIT_TARGET = `before:absolute before:left-1/2 before:top-1/2 before:h-full before:min-h-11 before:min-w-11 before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""]`;

const TEXT_BUTTON_CLASSES = `h-auto ${ACTION_BUTTON_MIN_HEIGHT_CLASSNAME} px-2.5 text-xs ${TEXT_HIT_TARGET}`;
const MARKETING_TEXT = `text-marketing-button leading-tight ${TEXT_HIT_TARGET}`;

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: TEXT_BUTTON_CLASSES,
  marketing: TEXT_BUTTON_CLASSES,
  'marketing-header': `h-auto min-h-7 px-3 ${MARKETING_TEXT}`,
  md: TEXT_BUTTON_CLASSES,
  lg: TEXT_BUTTON_CLASSES,
  icon: `h-9 w-9 px-0 ${ICON_HIT_TARGET_44}`,
  'icon-xs': `h-6 w-6 px-0 ${ICON_HIT_TARGET_44}`,
  'icon-sm': `h-7 w-7 px-0 ${ICON_HIT_TARGET_44}`,
  'icon-md': `h-8 w-8 px-0 ${ICON_HIT_TARGET_44}`,
  'icon-lg': `h-10 w-10 px-0 ${ICON_HIT_TARGET_44}`,
  // 44px container already satisfies the hit target.
  'icon-xl': 'h-11 w-11 px-0',
};

const buttonVariants = cva(
  'relative inline-flex items-center justify-center gap-1.5 rounded-full text-app [font-weight:var(--font-weight-medium)] tracking-normal press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface-page aria-disabled:pointer-events-none aria-disabled:opacity-[var(--state-disabled-opacity)] aria-disabled:text-(--color-text-disabled-token)',
  {
    variants: {
      variant: {
        ...BUTTON_VARIANT_CLASSES,
      },
      size: {
        ...BUTTON_SIZE_CLASSES,
      },
    },
    compoundVariants: [
      {
        variant: 'link',
        size: ['sm', 'marketing', 'md', 'lg'],
        className: 'w-auto min-w-0 px-0 py-0 aria-disabled:opacity-60',
      },
      {
        variant: 'link',
        size: ['icon', 'icon-xs', 'icon-sm', 'icon-md', 'icon-lg', 'icon-xl'],
        className: 'min-h-0 w-auto min-w-0 px-0 py-0 aria-disabled:opacity-60',
      },
      {
        variant: 'link',
        size: ['icon', 'icon-xs', 'icon-sm', 'icon-md', 'icon-lg', 'icon-xl'],
        className: `h-auto before:block ${ICON_HIT_TARGET_44}`,
      },
    ],
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

const DESTRUCTIVE_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-btn-destructive bg-btn-destructive text-btn-destructive-foreground hover:border-btn-destructive/95 hover:bg-btn-destructive/95',
  secondary:
    'border-0 bg-error-subtle text-error-text hover:bg-error-subtle hover:text-error-text',
  tertiary: 'text-error-text hover:bg-error-subtle hover:text-error-text',
  ghost: 'text-error-text hover:bg-error-subtle hover:text-error-text',
  link: 'text-error-text hover:text-error-text',
  frosted:
    'border-error-subtle bg-error-subtle text-error-text hover:bg-error-subtle hover:text-error-text',
  'frosted-ghost':
    'text-error-text hover:bg-error-subtle hover:text-error-text',
  'frosted-outline':
    'border-error-subtle text-error-text hover:bg-error-subtle hover:text-error-text',
};

function normalizeButtonVariant({
  variant,
  destructive,
}: {
  readonly variant?: ButtonVariantInput;
  readonly destructive: boolean;
}): { readonly variant: ButtonVariant; readonly destructive: boolean } {
  const normalized = normalizeButtonVariantContract({ variant, destructive });
  if (variant && variant !== normalized.variant) {
    warnDeprecatedButtonValue('variant', variant, normalized.variant);
  }
  return normalized;
}

function normalizeButtonSize(size?: ButtonSizeInput): ButtonSize {
  const normalized = normalizeButtonSizeContract(size);
  if (size && size !== normalized) {
    warnDeprecatedButtonValue('size', size, normalized);
  }
  return normalized;
}

export type ButtonProps<
  TVariant extends string | null | undefined = ButtonVariantInput | undefined,
  TSize extends string | null | undefined = ButtonSizeInput | undefined,
  TClass extends string | undefined = string | undefined,
> = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'size' | 'className'
> & {
  readonly variant?: ButtonPrimitiveVariantProp<TVariant>;
  readonly size?: ButtonPrimitiveSizeProp<TSize>;
  readonly className?: ButtonPrimitiveClassName<TClass>;
  readonly asChild?: boolean;
  readonly loading?: boolean;
  /** Opt-in state choreography for text pills; Slot/link/icon keep legacy rendering. */
  readonly pendingPresentation?: 'spinner' | 'morph';
  readonly actionState?: ButtonActionState;
  readonly stateLabels?: Partial<ButtonStateLabels>;
  /** @deprecated No-op. Every Button presses by default through the shared `press` utility. */
  readonly pressFeedback?: boolean;
  /** Opt-out for non-interactive display: no press. Disabled and busy never press either. */
  readonly static?: boolean;
  readonly destructive?: boolean;
};

function getDataState(loading: boolean, isDisabled: boolean): string {
  if (loading) return 'loading';
  if (isDisabled) return 'disabled';
  return 'idle';
}

function ButtonLoadingSpinner({
  primary,
  destructive,
}: {
  primary: boolean;
  destructive: boolean;
}) {
  return (
    <span className='absolute inset-0 flex items-center justify-center'>
      <Spinner
        size='sm'
        tone={primary ? 'inverse' : 'primary'}
        className={
          primary && destructive ? 'text-btn-destructive-foreground' : undefined
        }
        label='Loading'
      />
    </span>
  );
}

function ButtonContent({
  loading,
  children,
}: {
  loading: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      style={{ gap: 'inherit' }}
      className={cn(
        'inline-flex items-center justify-center',
        loading ? 'opacity-0' : 'opacity-100'
      )}
    >
      {children}
    </span>
  );
}

function ButtonRender<
  const TVariant extends ButtonVariantInput | undefined = undefined,
  const TSize extends ButtonSizeInput | undefined = undefined,
  const TClass extends string | undefined = undefined,
>(
  {
    className,
    variant,
    size,
    asChild = false,
    loading = false,
    pendingPresentation = 'spinner',
    actionState = 'idle',
    stateLabels,
    pressFeedback: _pressFeedback,
    static: isStatic = false,
    destructive = false,
    disabled,
    'aria-busy': ariaBusy,
    'aria-disabled': ariaDisabled,
    children,
    ...props
  }: ButtonProps<TVariant, TSize, TClass>,
  ref: React.ForwardedRef<HTMLButtonElement>
) {
  const Comp = asChild ? Slot : 'button';
  const isDisabled = disabled || loading;
  const hasPressFeedback = !isStatic && !isDisabled;
  const dataState = getDataState(loading, isDisabled);
  const normalizedVariant = normalizeButtonVariant({
    variant,
    destructive,
  });
  const normalizedSize = normalizeButtonSize(size);
  // Only exact, source-backed selections carry a Pen identity.
  const penMaster = resolveButtonPenMaster({
    variant: normalizedVariant.variant,
    size: normalizedSize,
    destructive: normalizedVariant.destructive,
  });
  const penContractProps = penMaster
    ? ({ 'data-pen-contract': penMaster.rootId } as const)
    : null;

  if (
    pendingPresentation === 'morph' &&
    !asChild &&
    normalizedVariant.variant !== 'link' &&
    !normalizedSize.startsWith('icon')
  ) {
    return (
      <ButtonMorph
        {...props}
        ref={ref}
        className={className}
        surfaceClassName={cn(
          buttonVariants({
            variant: normalizedVariant.variant,
            size: normalizedSize,
          }),
          normalizedVariant.destructive &&
            DESTRUCTIVE_CLASSES[normalizedVariant.variant]
        )}
        disabled={disabled}
        aria-busy={ariaBusy}
        aria-disabled={ariaDisabled}
        state={loading ? 'pending' : actionState}
        labels={stateLabels}
        primary={normalizedVariant.variant === 'primary'}
        destructive={normalizedVariant.destructive}
        data-variant={normalizedVariant.variant}
        data-size={normalizedSize}
      >
        {children}
      </ButtonMorph>
    );
  }

  const sharedProps = {
    ref,
    className: cn(
      normalizedSize === 'marketing-header' &&
        !normalizedVariant.destructive &&
        (normalizedVariant.variant === 'primary' ||
          normalizedVariant.variant === 'ghost')
        ? `ui-marketing-action press rounded-full ${BUTTON_SIZE_CLASSES[normalizedSize]}`
        : buttonVariants({
            variant: normalizedVariant.variant,
            size: normalizedSize,
          }),
      normalizedVariant.destructive &&
        DESTRUCTIVE_CLASSES[normalizedVariant.variant],
      'data-page-toolbar-primary' in props && 'min-h-7',
      normalizedSize === 'sm' &&
        props['aria-haspopup'] === 'menu' &&
        'min-h-7 [&:not(:is(header,th,[role=columnheader])_*)]:min-h-8',
      className,
      isDisabled && 'pointer-events-none'
    ),
    'aria-disabled': isDisabled ? true : ariaDisabled,
    'aria-busy': loading ? true : ariaBusy,
    'data-state': dataState,
    'data-variant': normalizedVariant.variant,
    'data-size': normalizedSize,
    'data-destructive': normalizedVariant.destructive ? 'true' : undefined,
    'data-press-feedback': hasPressFeedback ? 'true' : undefined,
    'data-static': isStatic ? 'true' : undefined,
  };

  // In asChild mode, Radix Slot owns the single-child validation.
  // Do NOT render additional wrappers/spinner here; apply styles/props to the child.
  const preventDisabledActivation = (event: React.SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  if (asChild) {
    // Next's server renderer can pass an opaque lazy child across the RSC
    // boundary. Radix Slot resolves that representation itself, while
    // React.Children.only rejects it before Slot gets the chance.
    const disabledChildProps = isDisabled
      ? {
          'aria-disabled': true,
          ...(loading ? { 'aria-busy': true } : {}),
          onClickCapture: preventDisabledActivation,
          onAuxClickCapture: preventDisabledActivation,
        }
      : null;
    const contractChild =
      (penContractProps || disabledChildProps) &&
      React.isValidElement<{
        'data-pen-contract'?: string;
      }>(children)
        ? React.cloneElement(children, {
            ...penContractProps,
            ...disabledChildProps,
          })
        : children;

    return (
      <Comp
        {...props}
        {...sharedProps}
        {...penContractProps}
        {...disabledChildProps}
      >
        {contractChild}
      </Comp>
    );
  }

  // Loading stays focusable (aria-disabled) and cancels activation instead.
  const buttonProps = {
    disabled,
    type: props.type ?? 'button',
    ...(loading && !disabled && { onClickCapture: preventDisabledActivation }),
  };

  return (
    <Comp {...props} {...sharedProps} {...buttonProps} {...penContractProps}>
      {loading && (
        <ButtonLoadingSpinner
          primary={normalizedVariant.variant === 'primary'}
          destructive={normalizedVariant.destructive}
        />
      )}
      <ButtonContent loading={loading}>{children}</ButtonContent>
    </Comp>
  );
}

const ButtonForward = React.forwardRef(ButtonRender);
ButtonForward.displayName = 'Button';

const Button = ButtonForward as <
  const TVariant extends ButtonVariantInput | undefined = undefined,
  const TSize extends ButtonSizeInput | undefined = undefined,
  const TClass extends string | undefined = undefined,
>(
  props: ButtonProps<TVariant, TSize, TClass> &
    React.RefAttributes<HTMLButtonElement>
) => React.ReactElement | null;

export type { ButtonSize, ButtonVariant };
export { BUTTON_SIZE_NAMES, BUTTON_VARIANT_NAMES, Button, buttonVariants };

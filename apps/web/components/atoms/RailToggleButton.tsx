'use client';

import { IconButton, TooltipShortcut } from '@jovie/ui';
import { Icon, type IconName } from '@/components/atoms/Icon';
import { railIconName } from '@/components/atoms/rail-icons';
import { cn } from '@/lib/utils';

export const RAIL_TOGGLE_BUTTON_CLASS =
  'text-tertiary-token aria-pressed:text-primary-token active:bg-transparent';

interface RailToggleButtonProps {
  readonly side: 'left' | 'right';
  readonly open: boolean;
  readonly pinned?: boolean;
  /** In-content controls opt out so a floating preview cannot cover them. */
  readonly previewTrigger?: boolean;
  /** Overrides the mirrored rail art, e.g. the flyout peek shows a pin. */
  readonly iconOverride?: IconName;
  readonly openLabel: string;
  readonly closedLabel: string;
  readonly onToggle: () => void;
  readonly disabled?: boolean;
  readonly indicator?: boolean;
  readonly controlsId?: string;
  readonly className?: string;
  /** Glyph size override; the sidebar header aligns it to its 16px row. */
  readonly iconClassName?: string;
  readonly dataTestId?: string;
  readonly iconTestId?: string;
}

/**
 * Canonical shell-rail control. Left and right rails share the same chrome,
 * hit target, focus behavior, and the Jovie-owned mirrored rail icon family
 * (open and closed art per side, no arrows; see rail-icons.ts).
 */
export function RailToggleButton({
  side,
  open,
  pinned,
  previewTrigger = true,
  iconOverride,
  openLabel,
  closedLabel,
  onToggle,
  disabled,
  indicator,
  controlsId,
  className,
  iconClassName,
  dataTestId,
  iconTestId,
}: RailToggleButtonProps) {
  const label = open ? openLabel : closedLabel;
  const iconName: IconName = iconOverride ?? railIconName(side, open);

  const button = (
    <IconButton
      type='button'
      variant='ghost'
      size='sm'
      aria-label={label}
      aria-controls={controlsId}
      aria-expanded={open}
      aria-pressed={pinned ?? open}
      data-rail-pinned={pinned ?? open}
      // A click on a keyboard-focused toggle can preserve :focus-visible.
      // Keep focus but suppress that ring until blur or the next key.
      onPointerDown={event =>
        event.currentTarget.setAttribute('data-pointer-focus', '')
      }
      onKeyDown={event =>
        event.currentTarget.removeAttribute('data-pointer-focus')
      }
      onBlur={event =>
        event.currentTarget.removeAttribute('data-pointer-focus')
      }
      onClick={onToggle}
      disabled={disabled}
      data-testid={dataTestId}
      data-rail-toggle={side}
      data-rail-preview-trigger={previewTrigger ? undefined : 'false'}
      className={cn(
        RAIL_TOGGLE_BUTTON_CLASS,
        'data-pointer-focus:focus-visible:ring-0 data-pointer-focus:focus-visible:ring-offset-0',
        indicator && 'relative',
        className
      )}
    >
      <Icon
        name={iconName}
        className={iconClassName ?? 'size-3.5'}
        strokeWidth={2}
        aria-hidden='true'
        data-testid={iconTestId}
      />
      {indicator && (
        <span
          aria-hidden='true'
          data-update-available
          className='pointer-events-none absolute end-0.5 top-0.5 size-1.5 rounded-full bg-accent'
        />
      )}
    </IconButton>
  );

  return (
    <TooltipShortcut label={label} side={side === 'left' ? 'right' : 'bottom'}>
      {button}
    </TooltipShortcut>
  );
}

import { PlainButton } from '@jovie/ui';
import { cn } from '@/lib/utils';
import { SIDEBAR_ENTRY_ROW_CLASS } from './sidebar-optical';
import { Tooltip } from './Tooltip';

// SidebarNavItem — single nav row in the shell sidebar. Icon + label with
// collapsed (icon-only) + nested (workspace child) + tight density modes.
// Active state: filled bg + primary-token text, no border (borderless chrome per #13217).
// Nested inactive: dimmer icon.
// Always wrapped in a Tooltip so collapsed mode still shows the label.

export interface ShellNavItem {
  readonly icon: React.ComponentType<{
    readonly className?: string;
    readonly strokeWidth?: number;
    readonly 'aria-hidden'?: boolean | 'true' | 'false';
  }>;
  readonly label: string;
  readonly active?: boolean;
  // Optional: clicking invokes this handler. Omit for visual-only items.
  readonly onActivate?: () => void;
}

export interface SidebarNavItemProps {
  readonly item: ShellNavItem;
  readonly collapsed: boolean;
  readonly nested?: boolean;
  readonly tight?: boolean;
}

interface SidebarNavChromeOptions {
  readonly active?: boolean;
  readonly calm?: boolean;
  readonly collapsed?: boolean;
  readonly nested?: boolean;
  readonly tight?: boolean;
  /** An absolute trailing action layers over the label's faded edge. */
  readonly trailingOverlay?: boolean;
  readonly tone?: 'default' | 'secondary' | 'primary';
  readonly className?: string;
}

// Create actions stay compact. New Chat uses the primary tone so an enabled
// create control cannot inherit muted/disabled icon chrome.
const SIDEBAR_SECONDARY_CHROME =
  'w-fit text-sidebar-item-foreground font-medium hover:bg-sidebar-accent';

// Elevated create treatment for the New Chat primary action.
const SIDEBAR_PRIMARY_CHROME =
  'w-fit bg-sidebar-accent/40 text-sidebar-item-foreground font-medium shadow-none hover:bg-sidebar-accent/70';

// Active state uses a quiet neutral fill with primary-token type and a Jovie teal icon.
// Avoid a left rail or guide decoration so every shared sidebar consumer keeps
// the same compact geometry.
// The active row carries the only soft glow in the rail (dimmed sidebar).
const SIDEBAR_ACTIVE_CHROME =
  'bg-sidebar-accent-active text-primary-token font-medium shadow-[0_0_20px_color-mix(in_oklab,var(--color-accent-blue)_14%,transparent)]';

// Dimmed until hover: labels rest at the tertiary tier and rise on hover.
const SIDEBAR_INACTIVE_CHROME =
  'text-tertiary-token hover:bg-sidebar-accent hover:text-sidebar-item-foreground';

function getToneClassName({
  active,
  tone,
}: Pick<SidebarNavChromeOptions, 'active' | 'nested' | 'tone'>): string {
  if (tone === 'primary') {
    return SIDEBAR_PRIMARY_CHROME;
  }

  if (tone === 'secondary') {
    return SIDEBAR_SECONDARY_CHROME;
  }

  if (active) {
    return SIDEBAR_ACTIVE_CHROME;
  }

  return SIDEBAR_INACTIVE_CHROME;
}

export function getSidebarNavRowClassName({
  active,
  collapsed,
  nested,
  calm,
  tone = 'default',
  className,
}: SidebarNavChromeOptions) {
  return cn(
    'relative grid items-center rounded-full transition-[background-color,box-shadow,color] duration-subtle ease-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-(--linear-bg-page)',
    'font-normal text-xs',
    collapsed
      ? 'h-(--app-shell-sidebar-row-height) w-10 mx-auto grid-cols-1 place-items-center'
      : cn(
          SIDEBAR_ENTRY_ROW_CLASS,
          'group-data-[collapsible=icon]:grid-cols-1 group-data-[collapsible=icon]:place-items-center'
        ),
    getToneClassName({ active, nested, tone }),
    // Founder lock 2026-09-25 (Linear-scale density): 28px calm rows. Active
    // state is the shared neutral tint from getToneClassName above — no
    // border, so resting and active rows share the same row geometry.
    calm &&
      !collapsed &&
      'rounded-lg text-(length:--text-app) after:absolute after:inset-x-0 after:-inset-y-1 after:lg:hidden',
    className
  );
}

export function getSidebarNavIconClassName({
  active,
  nested,
  tone,
  className,
}: SidebarNavChromeOptions) {
  const inactiveIconColor = nested
    ? 'text-sidebar-muted/55'
    : 'text-sidebar-muted/70';

  return cn(
    'size-(--app-shell-sidebar-icon-size) shrink-0 justify-self-center',
    // The selected row deliberately owns white label text. Keep its icon on
    // the canonical Jovie teal token so the active signal remains quiet.
    tone === 'primary'
      ? 'text-accent-teal!'
      : active && tone !== 'secondary'
        ? 'text-accent-teal!'
        : inactiveIconColor,
    className
  );
}

export function SidebarNavItem({
  item,
  collapsed,
  nested,
  tight,
}: SidebarNavItemProps) {
  const button = (
    <PlainButton
      type='button'
      onClick={item.onActivate}
      // Collapsed mode renders icon-only: the aria-label supplies the
      // accessible name (axe button-name). When the label is visible it is
      // identical, so label-in-name (WCAG 2.5.3) still holds.
      aria-label={item.label}
      aria-pressed={item.active || undefined}
      className={getSidebarNavRowClassName({
        active: item.active,
        collapsed,
        nested,
        tight,
      })}
    >
      <item.icon
        className={getSidebarNavIconClassName({
          active: item.active,
          nested,
          tight,
        })}
        strokeWidth={2}
        aria-hidden='true'
      />
      {!collapsed && (
        // These rows never render a trailing action over the label, so the
        // old terminal fade had nothing to serve — on the compact w-fit
        // create pills it sheared the trailing glyph ("Chat" -> "Cha") with
        // rail space still free (JOV-6181). Long labels still truncate
        // gracefully via overflow-hidden + text-clip.
        <span className='min-w-0 justify-self-stretch overflow-hidden whitespace-nowrap text-clip text-left'>
          {item.label}
        </span>
      )}
    </PlainButton>
  );

  return (
    <Tooltip label={item.label} side='right' block>
      {button}
    </Tooltip>
  );
}

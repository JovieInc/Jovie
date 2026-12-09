import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { DashboardBreadcrumbItem } from '@/types/dashboard';
import { VerticalDivider } from '../atoms/VerticalDivider';

export interface DashboardHeaderProps {
  readonly breadcrumbs: DashboardBreadcrumbItem[];
  readonly leading?: ReactNode;
  readonly sidebarTrigger?: ReactNode;
  /** Mirrored shared right-rail control, reserved immediately before title seam. */
  readonly railToggle?: ReactNode;
  /** Content shown after breadcrumb (left side) */
  readonly breadcrumbSuffix?: ReactNode;
  /** Content shown on right side */
  readonly action?: ReactNode;
  /** Shell-owned search surface with a persistent header slot. */
  readonly searchSurface?: ReactNode;
  /**
   * Main-plane command/search takes over the breadcrumb seam while active.
   * This deliberately changes the existing header rather than layering a
   * second search control over route content.
   */
  readonly commandPaletteHeader?: ReactNode;
  readonly isSearchActive?: boolean;
  /** Profile button slot shown on the far right of the mobile header */
  readonly mobileProfileSlot?: ReactNode;
  readonly showDivider?: boolean;
  /**
   * Renders the header without its opaque surface fill so a shell-level
   * ambient wash can bleed through (chat routes, #13386). Height, layout,
   * and content are unchanged — only the background fill differs.
   */
  readonly transparent?: boolean;
  readonly className?: string;
}

function HeaderTitle({
  usesSectionTitleLayout,
  currentLabel,
  rootLabel,
  breadcrumbSuffix,
}: {
  readonly usesSectionTitleLayout: boolean;
  readonly currentLabel: string;
  readonly rootLabel: string;
  readonly breadcrumbSuffix?: ReactNode;
}) {
  return (
    <>
      {usesSectionTitleLayout ? null : (
        <>
          <span className='max-sm:hidden shrink-0 text-2xs font-caption tracking-tight text-tertiary-token'>
            {rootLabel}
          </span>
          <ChevronRight className='max-sm:hidden size-3 shrink-0 text-quaternary-token/85' />
        </>
      )}
      <h1
        className={cn(
          'min-w-0 truncate font-semibold text-primary-token',
          'text-base leading-tight tracking-[-0.018em]',
          'sm:text-xs sm:leading-normal sm:tracking-tight'
        )}
      >
        {breadcrumbSuffix ?? currentLabel}
      </h1>
    </>
  );
}

export function DashboardHeader({
  breadcrumbs,
  leading,
  sidebarTrigger,
  railToggle,
  breadcrumbSuffix,
  action,
  searchSurface,
  commandPaletteHeader,
  isSearchActive = false,
  mobileProfileSlot,
  showDivider = false,
  transparent = false,
  className,
}: DashboardHeaderProps) {
  const currentLabel = breadcrumbs.at(-1)?.label ?? '';
  const rootLabel =
    breadcrumbs.length > 1 ? (breadcrumbs[0]?.label ?? 'Jovie') : 'Jovie';
  // A live chat title replaces the route label in place. Keep the one-item
  // breadcrumb geometry stable instead of inserting a root crumb after load.
  const usesSectionTitleLayout = breadcrumbs.length === 1;
  const showInlineSearch = Boolean(searchSurface);

  return (
    // JOV-7207: the reservation wrapper owns the window-controls overlap
    // padding (globals.css) so the drag box below starts past the titlebar
    // controls. Electron resolves app-region rects in document order,
    // ignoring z-index, and this header renders after the window controls:
    // while the rail is collapsed, a drag region whose border box includes
    // that padding stretches under the titlebar's sidebar toggle (and its
    // nav pill) and swallows their clicks. Keeping the reservation one level
    // above the box preserves the certified elevation contract -- the header
    // box is still the drag region (storybook-elevation asserts it computes
    // -webkit-app-region: drag) -- while its border box begins at the
    // controls' right edge, clear of the toggle in every rail state.
    <div data-top-spacing-owner='shell-header'>
      <header
        data-testid='dashboard-header'
        data-grid-anchor='desktop-content'
        data-electron-drag-region='true'
        className={cn(
          'z-20',
          // Keep ordinary headers on the AppShellFrame plane. Chat explicitly
          // opts into transparent so its owned ambient wash remains full bleed.
          transparent ? 'bg-transparent' : 'bg-(--app-shell-content-surface)',
          className
        )}
      >
        {/* Keep responsive chrome in one DOM owner. Breakpoint classes change
            presentation without duplicating headings, search, or actions in the
            accessibility tree. */}
        <div
          data-testid='dashboard-header-row'
          data-electron-drag-region='true'
          className={cn(
            'relative flex w-full items-center gap-2',
            'h-(--app-shell-header-height) min-h-(--app-shell-header-height)',
            'px-4 py-0 sm:px-(--app-shell-header-padding-x)'
          )}
        >
          {leading ? (
            <div className='max-sm:hidden flex items-center'>{leading}</div>
          ) : null}
          {sidebarTrigger ? (
            <div
              data-web-sidebar-control='true'
              className='max-lg:hidden items-center lg:flex'
            >
              {sidebarTrigger}
            </div>
          ) : null}
          {showDivider && sidebarTrigger && action ? (
            <div
              data-web-sidebar-control='true'
              className='max-lg:hidden lg:flex items-center'
            >
              <VerticalDivider />
            </div>
          ) : null}
          <div
            className='relative flex min-w-0 flex-1 items-center gap-2 tracking-[-0.012em]'
            data-search-active={isSearchActive ? 'true' : 'false'}
          >
            <div
              className='flex min-w-0 flex-1 items-center gap-2 sm:max-w-1/2'
              data-testid='dashboard-header-title-slot'
            >
              {commandPaletteHeader ? (
                <div
                  className='flex h-full min-w-0 flex-1 items-center'
                  data-testid='dashboard-command-palette-header'
                >
                  {commandPaletteHeader}
                </div>
              ) : (
                <HeaderTitle
                  usesSectionTitleLayout={usesSectionTitleLayout}
                  currentLabel={currentLabel}
                  rootLabel={rootLabel}
                  breadcrumbSuffix={breadcrumbSuffix}
                />
              )}
            </div>
            {showInlineSearch ? (
              <div
                data-testid='dashboard-header-search-slot'
                data-search-centered-top='true'
                className='pointer-events-none absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center p-0.5 max-sm:w-app-control-sm'
              >
                <div className='pointer-events-auto flex items-center justify-center'>
                  {searchSurface}
                </div>
              </div>
            ) : null}
            <div
              className='ml-auto flex h-7 w-7 shrink-0 items-center justify-center'
              data-testid='dashboard-header-rail-slot'
            >
              {railToggle}
            </div>
          </div>
          {action ? (
            <div
              data-shell-primary-action=''
              className={cn(
                'ml-auto flex shrink-0 items-center gap-1',
                'max-sm:[&_button]:h-app-control-sm max-sm:[&_button]:max-h-app-control-sm max-sm:[&_button]:rounded-full max-sm:[&_button]:shadow-none max-sm:[&_button>svg]:h-3.5 max-sm:[&_button>svg]:w-3.5'
              )}
            >
              {action}
            </div>
          ) : searchSurface ? null : (
            <div className='flex items-center gap-2 sm:hidden'>
              {mobileProfileSlot}
            </div>
          )}
        </div>
      </header>
    </div>
  );
}

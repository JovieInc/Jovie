import { type ReactNode, Suspense } from 'react';
import type { BrandVariant } from '@/lib/brand/tokens';
import { cn } from '@/lib/utils';
import { AppShellFrame } from './AppShellFrame';
import { SkeletonLoaderO } from './SkeletonLoaderO';

const NAV_ITEMS = [
  { key: 'nav-inbox', width: '60%' },
  { key: 'nav-issues', width: '75%' },
  { key: 'nav-views', width: '90%' },
  { key: 'nav-projects', width: '60%' },
  { key: 'nav-cycles', width: '75%' },
  { key: 'nav-teams', width: '90%' },
];

const NAV_ITEMS_2 = [
  { key: 'nav-settings', width: '50%' },
  { key: 'nav-help', width: '70%' },
  { key: 'nav-updates', width: '90%' },
  { key: 'nav-docs', width: '50%' },
];

function DefaultSidebarSkeleton({
  brandVariant,
  collapsed,
}: {
  readonly brandVariant: BrandVariant;
  readonly collapsed: boolean;
}) {
  return (
    <div
      // Match Sidebar's desktop allocation without requiring its provider.
      data-rail-pinned={!collapsed}
      style={{ width: collapsed ? 0 : 'var(--app-shell-sidebar-width)' }}
      className={cn(
        'max-lg:hidden bg-sidebar lg:flex overflow-hidden lg:shrink-0 lg:flex-col',
        brandVariant === 'ov' && 'ov-mode'
      )}
    >
      <div
        className={cn(
          'flex h-(--app-shell-header-height) items-center gap-2 px-(--app-shell-sidebar-inset) py-0.5',
          collapsed && 'justify-center'
        )}
      >
        <div className='skeleton h-6 w-6 rounded-md' />
        {!collapsed && <div className='skeleton h-4 w-24 rounded' />}
      </div>

      <div className={cn('flex-1 space-y-1 px-2.5 pt-1.5')}>
        {NAV_ITEMS.map(item => (
          <div
            key={item.key}
            className={cn(
              'flex h-7 items-center gap-2 rounded-md px-1.5',
              collapsed && 'justify-center'
            )}
          >
            <div className='skeleton h-3.5 w-3.5 shrink-0 rounded' />
            {!collapsed && (
              <div
                className='skeleton h-3 rounded'
                style={{ width: item.width }}
              />
            )}
          </div>
        ))}

        {!collapsed && (
          <div className='pb-1 pt-3'>
            <div className='skeleton ml-1.5 h-3 w-16 rounded' />
          </div>
        )}

        {NAV_ITEMS_2.map(item => (
          <div
            key={item.key}
            className={cn(
              'flex h-7 items-center gap-2 rounded-md px-1.5',
              collapsed && 'justify-center'
            )}
          >
            <div className='skeleton h-3.5 w-3.5 shrink-0 rounded' />
            {!collapsed && (
              <div
                className='skeleton h-3 rounded'
                style={{ width: item.width }}
              />
            )}
          </div>
        ))}
      </div>

      <div className={cn('flex items-center gap-2 px-2.5 pb-2 pt-1')}>
        <div className='skeleton h-7 w-7 shrink-0 rounded-full' />
        {!collapsed && <div className='skeleton h-3 w-20 rounded' />}
      </div>
    </div>
  );
}

export function AppShellSkeleton({
  main: mainOverride,
  audioPlayer,
  brandVariant = 'jovie',
  sidebarCollapsed = false,
  sidebar: sidebarOverride,
}: {
  /** Persisted desktop sidebar state supplied by the loading boundary. */
  readonly sidebarCollapsed?: boolean;
  readonly main?: ReactNode;
  readonly audioPlayer?: ReactNode;
  /** Brand skin for the sidebar fallback. */
  readonly brandVariant?: BrandVariant;
  /**
   * Override the sidebar skeleton. Pass `null` for unauthenticated onboarding
   * surfaces (e.g. /start) that intentionally render without sidebar.
   * Undefined falls back to the standard nav skeleton.
   */
  readonly sidebar?: ReactNode | null;
} = {}) {
  const resolvedSidebar =
    sidebarOverride !== undefined ? (
      sidebarOverride
    ) : (
      <DefaultSidebarSkeleton
        brandVariant={brandVariant}
        collapsed={sidebarCollapsed}
      />
    );

  // Keep the first-boot announcement available even if the frame suspends.
  const status = (
    <p className='sr-only' role='status'>
      Loading your workspace…
    </p>
  );

  // The live shell can replace this fallback before its last rows or audio
  // tray stream in. Give the frame its own boundary so late segments never
  // target placeholders that were removed with the fallback.
  return (
    <Suspense fallback={status}>
      {status}
      <AppShellFrame
        brandVariant={brandVariant}
        placeholder
        sidebar={resolvedSidebar}
        header={
          <header
            // Shell V1 header sits on the rounded content surface — no border-b,
            // matches the compact header token used by DashboardHeader so the
            // Suspense fallback doesn't shift the breadcrumb down a row.
            className={cn(
              'flex h-(--app-shell-header-height) shrink-0 items-center gap-2 bg-(--app-shell-content-surface) px-app-header'
            )}
          >
            <div className='skeleton h-4 w-20 rounded' />
            <div className='skeleton h-4 w-4 rounded opacity-30' />
            <div className='skeleton h-4 w-28 rounded' />
            <SkeletonLoaderO className='ml-auto' />
          </header>
        }
        audioPlayer={audioPlayer}
        main={
          mainOverride ?? (
            <div className='mx-auto flex h-full w-full max-w-5xl p-4 sm:p-6'>
              <div className='w-full space-y-4 p-1 sm:p-2'>
                <div className='flex items-center justify-between'>
                  <div className='space-y-2'>
                    <div className='skeleton h-6 w-52 rounded-md' />
                    <div className='skeleton h-4 w-72 rounded' />
                  </div>
                  <div className='skeleton h-9 w-28 rounded-md' />
                </div>

                <div className='space-y-2 p-2.5'>
                  <div className='grid grid-cols-[minmax(0,1.4fr)_110px_68px] gap-3 border-b border-subtle/60 pb-2'>
                    <div className='skeleton h-3 w-24 rounded' />
                    <div className='skeleton h-3 w-16 rounded' />
                    <div className='skeleton h-3 w-12 rounded' />
                  </div>
                  {[1, 2, 3, 4, 5].map(row => (
                    <div
                      key={`app-shell-row-${row}`}
                      className='grid grid-cols-[minmax(0,1.4fr)_110px_68px] items-center gap-3 py-1'
                    >
                      <div className='skeleton h-4 w-full rounded' />
                      <div className='skeleton h-4 w-20 rounded' />
                      <div className='skeleton h-4 w-12 rounded' />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )
        }
      />
    </Suspense>
  );
}

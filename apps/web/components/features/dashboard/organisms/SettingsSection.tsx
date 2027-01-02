'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { NavigationDestinationReady } from '@/components/features/dashboard/NavigationDestinationReady';
import { SidebarContext } from '@/components/shell/SidebarContext';
import { useIsElectronRuntime } from '@/lib/desktop/electron-bridge';
import { applyRootTitleTemplate } from '@/lib/seo/document-title';
import { cn } from '@/lib/utils';
import styles from './SettingsSection.module.css';
import { SettingsSectionSwitcher } from './SettingsSectionSwitcher';

export interface SettingsSectionProps {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly headerAction?: React.ReactNode;
  readonly mobilePage?: {
    readonly title: string;
    readonly backHref: string;
    readonly backLabel: string;
  };
}

/**
 * A settings page: one plain page title, then its SettingsGroups. Web and
 * the Mac app render the same body (no breadcrumb or border). In the Mac app
 * the title lives INSIDE the window title bar strip — vertically centered on
 * the traffic-light row while the strip around it stays the drag region, like
 * Linear's Preferences (certified by the storybook-elevation native-band
 * contract: the title center must sit within 2px of the sidebar toggle).
 */
export function SettingsSection({
  id,
  title,
  description,
  children,
  className,
  headerAction,
  mobilePage,
}: SettingsSectionProps) {
  React.useEffect(() => {
    document.title = applyRootTitleTemplate(title);
  }, [title]);
  const isDesktop = useIsElectronRuntime();
  const sidebar = React.useContext(SidebarContext);
  const label =
    sidebar && (!sidebar.open || sidebar.isMobile) ? (
      <SettingsSectionSwitcher title={title} />
    ) : (
      title
    );
  const section = (
    <section
      id={id}
      aria-label={title}
      className={cn('scroll-mt-6', className)}
    >
      <NavigationDestinationReady destination='settings' />
      {isDesktop ? (
        <div
          data-testid='settings-titlebar'
          data-top-spacing-owner='shell-header'
          data-electron-drag-region='true'
        >
          {/* The 44px child row IS the native band (globals.css pins its
              height to --electron-titlebar-height): centering the title in it
              puts the title on the traffic-light row instead of one band
              below it. Buttons inside are no-drag via the drag-region CSS. */}
          <div className='flex items-center justify-between gap-3 px-4 sm:px-(--app-shell-header-padding-x)'>
            <h1 className='min-w-0 truncate text-xl font-medium text-primary-token'>
              {label}
            </h1>
            {headerAction ? (
              <div className='flex shrink-0 items-center gap-2'>
                {headerAction}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div
          data-top-spacing-owner='shell-header'
          className='flex h-(--app-shell-header-height) items-center justify-between gap-3 px-4 sm:px-(--app-shell-header-padding-x)'
        >
          {/* Align the larger desktop type with the shell title baseline. */}
          <h1 className='min-w-0 truncate font-semibold text-primary-token text-xl leading-tight tracking-tight sm:pb-1 sm:text-base'>
            {label}
          </h1>
          {headerAction ? (
            <div className='flex shrink-0 items-center gap-2'>
              {headerAction}
            </div>
          ) : null}
        </div>
      )}
      <div
        className='mx-auto min-w-0 w-full max-w-(--app-shell-content-max-settings) space-y-6'
        data-settings-layout-column='true'
      >
        <div className='space-y-8 px-(--app-shell-content-padding-x) py-(--app-shell-content-padding-y)'>
          {description ? (
            <p className='text-xs text-secondary-token'>{description}</p>
          ) : null}
          {children}
        </div>
      </div>
    </section>
  );

  if (!mobilePage) return section;

  return (
    <>
      <div className='px-3 pt-3 lg:hidden'>
        <header
          data-testid='dashboard-header'
          data-top-spacing-owner='shell-header'
          className='flex h-(--app-shell-header-height) items-center'
        >
          <Link
            className='-ms-3 grid size-11 place-items-center'
            href={mobilePage.backHref}
            aria-label={mobilePage.backLabel}
          >
            <ArrowLeft size={21} aria-hidden />
          </Link>
        </header>
        <h1
          data-shell-large-title='true'
          className={`truncate ${styles.heading}`}
        >
          {mobilePage.title}
        </h1>
      </div>
      {section}
    </>
  );
}

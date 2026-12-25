'use client';

import { ExternalLink, Settings, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import {
  isNavigationItemActive,
  mobilePrimaryNavigation,
  settingsNavItem,
} from '@/features/dashboard/dashboard-nav';
import { NavMenuInteractiveElement } from '@/features/dashboard/dashboard-nav/NavMenuItem';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useProfileData } from '@/hooks/useProfileData';
import { useIsElectronRuntime } from '@/lib/desktop/electron-bridge';
import {
  type NavigationTelemetryContext,
  navigationInputMethodFromClick,
  startNavigationTelemetry,
  trackNavigationImpressions,
} from '@/lib/tracking/navigation-telemetry';
import { cn } from '@/lib/utils';
import styles from './DashboardMobileTabs.module.css';

export function MobileProfileLinks() {
  const { profileHref } = useProfileData(true);
  return (
    <div className={cn(styles.profileLinks, 'flex items-center lg:hidden')}>
      {profileHref ? (
        <Link
          href={profileHref}
          className='grid size-11 place-items-center'
          aria-label='Public Profile'
        >
          <ExternalLink size={20} aria-hidden />
        </Link>
      ) : null}
      <Link
        href={settingsNavItem.href}
        className='grid size-11 place-items-center'
        aria-label={settingsNavItem.name}
      >
        <Settings size={21} strokeWidth={1.5} aria-hidden />
      </Link>
    </div>
  );
}

export interface DashboardMobileTabsProps {
  readonly className?: string;
}

export function DashboardMobileTabs({
  className,
}: DashboardMobileTabsProps): React.JSX.Element {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const isMobile = useMediaQuery('(max-width: 1023px)');
  const isElectron = useIsElectronRuntime();
  const context = useMemo<NavigationTelemetryContext>(
    () => ({
      isElectron,
      isMobile: true,
      navVariant: 'canonical_identity_work_v1',
    }),
    [isElectron]
  );

  useEffect(() => {
    if (!isMobile) return;
    trackNavigationImpressions(
      mobilePrimaryNavigation.map(item => item.id),
      pathname,
      context
    );
  }, [isMobile, pathname, context]);

  return (
    <nav
      aria-label='Dashboard Tabs'
      data-layout='in-flow'
      className={cn(styles.tabs, 'before:mask-t-from-0% lg:hidden', className)}
    >
      {mobilePrimaryNavigation.map(item => {
        const Icon = item.id === 'audience' ? Users : item.icon;
        return (
          <NavMenuInteractiveElement
            key={item.id}
            item={item}
            className='min-w-11 min-h-11'
            isActive={isNavigationItemActive(item, pathname, searchParams)}
            onLinkClick={event => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              startNavigationTelemetry({
                itemId: item.id,
                sourcePathname: query ? `${pathname}?${query}` : pathname,
                destinationHref: item.href,
                inputMethod: navigationInputMethodFromClick(event.detail),
                context,
              });
            }}
          >
            <Icon width={22} height={22} strokeWidth={1.5} aria-hidden />
            <span className='sr-only'>{item.name}</span>
          </NavMenuInteractiveElement>
        );
      })}
    </nav>
  );
}

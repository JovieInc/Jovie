import type { ReactNode } from 'react';
import type { LogoVariant } from '@/components/atoms/Logo';
import { SkipToContent } from '@/components/atoms/SkipToContent';
import type { MarketingHeaderBrand } from '@/data/marketing/headerBrand';
import type { MarketingPageContract } from '@/data/marketing/pageContracts';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import type { ResolvedSiteChrome } from '@/lib/content-records/site-chrome.resolve';
import { cn } from '@/lib/utils';
import { MarketingFooter } from './MarketingFooter';
import {
  MarketingHeader,
  type MarketingHeaderCta,
  type MarketingHeaderNavLink,
  type MarketingHeaderVariant,
} from './MarketingHeader';
import { MarketingPageContractMarkers } from './MarketingPageContractMarkers';
import {
  PUBLIC_SHELL_MAIN_DOCKED_CLASS,
  PUBLIC_SHELL_MAIN_OFFSET_CLASS,
  PUBLIC_SHELL_MARKETING_CHROME_CLASS,
} from './public-shell.constants';

export interface PublicPageShellProps {
  readonly children: React.ReactNode;
  /** Published site chrome from `getSiteChrome()`; code default when omitted. */
  readonly chrome?: ResolvedSiteChrome;
  readonly className?: string;
  readonly footerClassName?: string;
  /** Pen design-diff section id for the footer. */
  readonly footerPenSection?: string;
  /** Decorative art behind the footer content (the homepage Orbit horizon). */
  readonly footerDecoration?: ReactNode;
  /**
   * Footer CTA band. Off by default on the canonical marketing chrome: every
   * public page shares one footer (the link columns and the legal row) and
   * owns its own final CTA in the page body.
   */
  readonly footerShowCta?: boolean;
  /** Defaults to `expanded` on the canonical marketing chrome. */
  readonly footerVariant?: 'auto' | 'expanded' | 'minimal';
  /**
   * The one public frame: the canonical marketing header, the shared page
   * column (`.marketing-chrome`) and the canonical footer. Every public page
   * (marketing, legal, playlists, brand and their 404s) mounts it.
   */
  readonly canonicalMarketingHeader?: boolean;
  readonly headerVariant?: MarketingHeaderVariant;
  /** Overrides the per-page header brand config (icon-only vs lockup). */
  readonly headerBrand?: MarketingHeaderBrand;
  readonly headerCta?: MarketingHeaderCta;
  /** Header shows Log in only, no primary CTA. */
  readonly headerHidePrimaryCta?: boolean;
  /** Wordmark at the left of the header (the homepage). */
  readonly headerLeftWordmark?: boolean;
  readonly logoSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  readonly logoVariant?: LogoVariant;
  readonly mainClassName?: string;
  /**
   * Apply the fixed-header top offset to <main>. The homepage hero owns its
   * own spacing, so the (home) layout opts out. With the offset on, a
   * leading `.marketing-hero-dock` hero bleeds under the docked header.
   */
  readonly mainOffset?: boolean;
  readonly navLinks?: readonly MarketingHeaderNavLink[];
  /**
   * Route-owned page contract for the hidden markers. Pass it from layouts
   * whose SSR `usePathname()` is not the browser pathname (the homepage), so
   * server and client render the same markers.
   */
  readonly pageContract?: MarketingPageContract;
  readonly showHomepageCenterNav?: boolean;
  readonly skipToContent?: boolean;
  /**
   * Chrome between `<main>` and the footer (product-update signup strips). Kept
   * outside `<main>` so route DOM certification does not treat it as page narrative.
   */
  readonly preFooter?: ReactNode;
}

export function PublicPageShell({
  children,
  chrome,
  className,
  footerClassName,
  footerPenSection,
  footerDecoration,
  footerShowCta,
  footerVariant,
  canonicalMarketingHeader = false,
  headerBrand,
  headerCta,
  headerHidePrimaryCta = false,
  headerLeftWordmark = false,
  headerVariant = 'landing',
  logoSize = 'xs',
  logoVariant,
  mainClassName,
  mainOffset = true,
  navLinks,
  pageContract,
  showHomepageCenterNav,
  skipToContent = true,
  preFooter,
}: Readonly<PublicPageShellProps>) {
  return (
    <div
      // JOV-INV-032: svh avoids iOS Safari 100vh chrome jumps on public web.
      // Canonical marketing layouts share one header and one page column
      // (the homepage v3 chrome); MarketingChrome.css owns those rules.
      className={cn(
        'flex min-h-svh flex-col',
        canonicalMarketingHeader && PUBLIC_SHELL_MARKETING_CHROME_CLASS,
        className
      )}
      data-public-page-shell
      data-pen-contract={MARKETING_PEN_CONTRACT_IDS.shell.publicPage}
    >
      {skipToContent ? <SkipToContent /> : null}
      <MarketingHeader
        canonicalMarketing={canonicalMarketingHeader}
        brand={headerBrand}
        chromeNav={chrome?.nav}
        logoSize={logoSize}
        logoVariant={logoVariant}
        navLinks={navLinks}
        primaryCta={headerCta}
        hidePrimaryCta={headerHidePrimaryCta}
        leftWordmark={headerLeftWordmark}
        showHomepageCenterNav={showHomepageCenterNav}
        variant={headerVariant}
      />
      <main
        id='main-content'
        tabIndex={skipToContent ? -1 : undefined}
        className={cn(
          'flex flex-1 flex-col',
          mainOffset
            ? [PUBLIC_SHELL_MAIN_OFFSET_CLASS, PUBLIC_SHELL_MAIN_DOCKED_CLASS]
            : undefined,
          mainClassName
        )}
      >
        <MarketingPageContractMarkers contract={pageContract} />
        {children}
      </main>
      {preFooter}
      <MarketingFooter
        className={footerClassName}
        columns={chrome?.footerColumns}
        penSection={footerPenSection}
        decoration={footerDecoration}
        showCta={footerShowCta ?? !canonicalMarketingHeader}
        legalLinks={chrome?.legalLinks}
        variant={
          footerVariant ?? (canonicalMarketingHeader ? 'expanded' : undefined)
        }
      />
    </div>
  );
}

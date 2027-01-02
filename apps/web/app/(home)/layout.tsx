import './home.css';
import localFont from 'next/font/local';
import '../../components/marketing/MarketingSnapRail.css';
import { WebMcpTools } from '@/components/marketing/WebMcpTools';
import { ClientProviders } from '@/components/providers/ClientProviders';
import { PublicPageShell } from '@/components/site/PublicPageShell';
import { getMarketingPageContractForRouteGlob } from '@/data/marketing/pageContracts';
import { getSiteChrome } from '@/lib/content-records/site-chrome.server';

export const revalidate = false;

// Geist Mono sets the approved v3 meta line (callouts, chapter index, specs
// detail). Homepage only, not preloaded: it is never the largest paint.
const geistMono = localFont({
  src: '../../public/fonts/GeistMono-Latin.woff2',
  variable: '--font-geist-mono',
  display: 'swap',
  preload: false,
  weight: '400 500',
});

// The homepage is statically prerendered, and its server-side usePathname()
// is not "/" (the markup shipped without the page-contract markers and with
// the default /signup CTA and an extra footer CTA). The browser then rendered both from "/" and React
// threw hydration error #418 on every visit. Resolve the route-owned values
// here, once, so the server and the client render identical markup.
function withoutPreSave<
  T extends {
    footerColumns: readonly { links: readonly { href: string }[] }[];
  },
>(chrome: T): T {
  return {
    ...chrome,
    footerColumns: chrome.footerColumns.map(column => ({
      ...column,
      links: column.links.filter(link => link.href !== '/product/pre-save'),
    })),
  };
}

const HOME_PAGE_CONTRACT =
  getMarketingPageContractForRouteGlob('(home)/page.tsx') ?? undefined;

export default async function HomeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The approved v3 footer is the published chrome as is: 15 links in
  // Product, Company and Resources, and Privacy and Terms in the legal row.
  const chrome = withoutPreSave(await getSiteChrome());
  // The homepage uses the one canonical marketing shell: the docked
  // landing header (with the Customers flyout) and the full footer. The
  // hero opts into `marketing-hero-dock`, so its cinematic field bleeds
  // under the docked header to y=0 while the shell's header offset keeps
  // the rest of the page below the fixed bar.
  return (
    <ClientProviders forceSignedOutDefaults>
      <PublicPageShell
        chrome={chrome}
        className={`${geistMono.variable} home-viewport home-viewport--hero-canvas min-h-svh overflow-x-clip bg-base text-primary-token`}
        footerClassName='hv3 hv3-footer'
        footerPenSection='footer'
        footerShowCta={false}
        footerVariant='expanded'
        canonicalMarketingHeader
        // Tim, 2026-12-27: the homepage header carries no page links, so the
        // claim stays the one next step. The footer still lists every page.
        navLinks={[]}
        pageContract={HOME_PAGE_CONTRACT}
      >
        {children}
        <WebMcpTools />
      </PublicPageShell>
    </ClientProviders>
  );
}

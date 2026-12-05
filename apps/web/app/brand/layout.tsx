import '../../components/marketing/MarketingSnapRail.css';
import '../../components/marketing/artist-profile/ArtistProfileLandingPage.css';
import { PublicPageShell } from '@/components/site/PublicPageShell';
import { getSiteChrome } from '@/lib/content-records/site-chrome.server';

export const revalidate = false;

// /brand uses the one public frame: the canonical marketing header (same
// links and CTA as every marketing page), the shared page column and the
// canonical footer.
export default async function BrandLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const chrome = await getSiteChrome();
  return (
    <PublicPageShell
      chrome={chrome}
      className='system-b-marketing dark system-b-brand-layout'
      canonicalMarketingHeader
      mainClassName='system-b-brand-main'
    >
      {children}
    </PublicPageShell>
  );
}

import '../(home)/home.css';
import '../../components/marketing/MarketingSnapRail.css';
import '../../components/marketing/artist-profile/ArtistProfileLandingPage.css';
import { MarketingEmailSignup } from '@/components/marketing/MarketingEmailSignup';
import { ClientProviders } from '@/components/providers/ClientProviders';
import { PublicPageShell } from '@/components/site/PublicPageShell';
import { MarketingEnhancements } from '@/features/home/MarketingEnhancements';
import { MarketingClickBeacon } from '@/features/tracking/MarketingClickBeacon';
import { getSiteChrome } from '@/lib/content-records/site-chrome.server';

export const revalidate = false;

export default async function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const chrome = await getSiteChrome();
  return (
    <ClientProviders forceSignedOutDefaults>
      <PublicPageShell
        chrome={chrome}
        className='system-b-marketing overflow-x-clip bg-base text-primary-token'
        canonicalMarketingHeader
        footerVariant='expanded'
        preFooter={<MarketingEmailSignup />}
      >
        {children}
        <MarketingEnhancements />
        <MarketingClickBeacon />
        <div aria-hidden='true' className='marketing-noise' />
      </PublicPageShell>
    </ClientProviders>
  );
}

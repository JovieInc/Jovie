import '../../components/marketing/MarketingSnapRail.css';
import '../../components/marketing/artist-profile/ShellCtaButton.css';
import { MarketingContainer } from '@/components/marketing';
import { NotFoundPageContent } from '@/components/site/NotFoundPageContent';
import { PublicPageShell } from '@/components/site/PublicPageShell';

export default function NotFound() {
  // This boundary only mounts under /[username]. Any miss here is a profile
  // lookup failure — avoid headers() so ISR profile routes stay static on the
  // standalone production server used by PR smoke. Same frame and design as
  // app/not-found.tsx (the one public 404); only the copy names the profile.
  const variant = 'profile-miss' as const;
  return (
    <PublicPageShell
      className='system-b-root-not-found-page system-b-marketing dark overflow-x-clip'
      canonicalMarketingHeader
    >
      <MarketingContainer
        width='page'
        className='system-b-root-not-found-container'
      >
        <div
          data-testid='not-found'
          className='system-b-root-not-found-content'
        >
          <NotFoundPageContent variant={variant} surface='root' />
        </div>
      </MarketingContainer>
    </PublicPageShell>
  );
}

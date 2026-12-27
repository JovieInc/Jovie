import '../components/marketing/MarketingSnapRail.css';
import '../components/marketing/artist-profile/ShellCtaButton.css';
import { MarketingContainer } from '@/components/marketing/MarketingContainer';
import { NotFoundPageContent } from '@/components/site/NotFoundPageContent';
import { LazyPublicPageShell } from '@/components/site/PublicPageShell.lazy';
import { NOT_FOUND_METADATA } from '@/lib/seo/not-found-metadata';

export const metadata = NOT_FOUND_METADATA;

// The one public 404: the canonical frame (marketing header, page column,
// footer) around NotFoundPageContent. It renders the code-default chrome
// synchronously: it is the fallback page, so it must not depend on a store
// read to draw.
export default function NotFound() {
  return (
    <LazyPublicPageShell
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
          <NotFoundPageContent variant='generic' surface='root' />
        </div>
      </MarketingContainer>
    </LazyPublicPageShell>
  );
}

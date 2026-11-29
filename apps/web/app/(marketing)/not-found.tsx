import '../../components/marketing/artist-profile/ShellCtaButton.css';
import { MarketingContainer } from '@/components/marketing';
import { NotFoundPageContent } from '@/components/site/NotFoundPageContent';

export const revalidate = false;

/**
 * Not-found page for all marketing routes: the one public 404 design
 * (NotFoundPageContent, as app/not-found.tsx renders it). The (marketing)
 * layout already provides the canonical frame (header and footer), so this
 * file must NOT add its own chrome. The 404 title comes from
 * NOT_FOUND_METADATA in the missing route's generateMetadata.
 */
export default function NotFound() {
  return (
    <MarketingContainer
      width='page'
      className='system-b-root-not-found-container'
    >
      <div data-testid='not-found' className='system-b-root-not-found-content'>
        <NotFoundPageContent variant='generic' surface='root' />
      </div>
    </MarketingContainer>
  );
}

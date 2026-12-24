import { UTM_LINKS_COPY } from '@/data/utmLinksCopy';
import { ProductFeatureLanding } from '../ProductFeatureLanding';
import { ShareMenuShowcase } from './ShareMenuShowcase';

export function UtmLinksLanding() {
  return (
    <ProductFeatureLanding
      slug='utm-links'
      kind='panel'
      owner='apps/web/app/(marketing)/product/utm-links/UtmLinksLanding.tsx'
      copy={UTM_LINKS_COPY}
    >
      <ShareMenuShowcase />
    </ProductFeatureLanding>
  );
}

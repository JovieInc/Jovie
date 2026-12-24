import {
  getReleaseSchedulingFixture,
  RELEASE_SCHEDULING_COPY,
} from '@/data/releaseSchedulingCopy';
import { ProductFeatureLanding } from '../ProductFeatureLanding';
import { ReleaseSchedulingFields } from './ReleaseSchedulingFields';

export function ReleaseSchedulingLanding() {
  return (
    <ProductFeatureLanding
      slug='release-scheduling'
      kind='panel'
      showRelease
      owner='apps/web/app/(marketing)/product/release-scheduling/ReleaseSchedulingLanding.tsx'
      copy={RELEASE_SCHEDULING_COPY}
    >
      <ReleaseSchedulingFields fixture={getReleaseSchedulingFixture()} />
    </ProductFeatureLanding>
  );
}

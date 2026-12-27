import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureBeside,
  MarketingFeatureOverTime,
  MarketingFeatureWide,
} from '@/components/marketing/MarketingFeatureSections';
import {
  SMART_LINKS_PAGE_COPY,
  type SmartLinksPageWords,
} from '@/data/marketing/smartLinksPageCopy';
import {
  getProductShot,
  type ProductShotId,
} from '@/lib/screenshots/product-shots';
import { SmartLinksSignUpProof } from './SmartLinksProofs';

const OWNER = 'apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx';
const PHONE_LAYOUT = '(max-width: 47.99rem)';

/**
 * One section proof, captured from the real components in SmartLinksProofs
 * (product-shots.ts), so the page ships a picture instead of their markup.
 * AVIF where the browser takes it; below 48rem it swaps to the same proof
 * captured at the phone layout.
 */
function SmartLinksShot({
  id,
  testId,
}: Readonly<{ id: ProductShotId; testId: string }>) {
  const shot = getProductShot(id);
  return (
    <picture data-testid={testId}>
      {shot.mobile ? (
        <source
          media={PHONE_LAYOUT}
          srcSet={shot.mobile.webp}
          width={shot.mobile.width}
          height={shot.mobile.height}
        />
      ) : null}
      <source type='image/avif' srcSet={shot.avif} />
      <ImageryStage
        src={shot.webp}
        alt={shot.alt}
        width={shot.width}
        height={shot.height}
        unoptimized
        loading='lazy'
        // The shot carries its own phone edge; drop the global image hairline.
        className='outline-none'
      />
    </picture>
  );
}

/**
 * The sections under the /smart-links route opening (JOV-17951, 22:01 UTC
 * drawings), on the shared feature layouts, rendered on the server. Release
 * day starts at "Cover shown": the held-back cover state is not live yet.
 * The sign-up section renders only with the draft words, because its
 * headline is not approved.
 */
export function SmartLinksSections({
  words,
}: Readonly<{ words: SmartLinksPageWords }>) {
  return (
    <>
      <MarketingFeatureOverTime
        headingId='smart-links-release-day'
        owner={OWNER}
        title={words.overTime.title}
        support={words.overTime.support}
        states={[
          {
            id: 'cover-shown',
            label: SMART_LINKS_PAGE_COPY.labels.coverShown,
            product: (
              <SmartLinksShot
                id='smart-links-cover-shown'
                testId='smart-links-cover-shown'
              />
            ),
          },
          {
            id: 'out',
            label: SMART_LINKS_PAGE_COPY.labels.out,
            product: (
              <SmartLinksShot id='smart-links-out' testId='smart-links-out' />
            ),
          },
        ]}
      />

      {words.signUp ? (
        <MarketingFeatureBeside
          headingId='smart-links-sign-up'
          owner={OWNER}
          title={words.signUp.title}
          support={words.signUp.support}
          flip
        >
          <div data-testid='smart-links-sign-up'>
            <SmartLinksSignUpProof />
          </div>
        </MarketingFeatureBeside>
      ) : null}

      <MarketingFeatureWide
        headingId='smart-links-remembers'
        owner={OWNER}
        title={words.remembers.title}
        support={words.remembers.support}
      >
        <SmartLinksShot
          id='smart-links-remembers'
          testId='smart-links-remembers'
        />
      </MarketingFeatureWide>

      <MarketingFeatureWide
        headingId='smart-links-every-release'
        owner={OWNER}
        title={words.everyRelease.title}
        support={words.everyRelease.support}
      >
        <SmartLinksShot
          id='smart-links-every-release'
          testId='smart-links-every-release'
        />
      </MarketingFeatureWide>
    </>
  );
}

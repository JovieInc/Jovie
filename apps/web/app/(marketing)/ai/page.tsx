import { ProfileEditPreviewCard } from '@/components/features/dashboard/organisms/ProfileEditPreviewCard';
import { ArtistStoryClaim } from '@/components/marketing/ArtistStoryClaim';

import '@/styles/system-b-app.css';

import type { Metadata } from 'next';
import { RowBody, RowVisual } from '@/components/jovie/components/picker-rows';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { APP_ROUTES } from '@/constants/routes';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { ASK_STORY as story } from '@/data/marketing/artistStories';
import { documentTitle } from '@/lib/seo/document-title';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';
import '@/components/marketing/ArtistStory.css';

export const revalidate = false;
export const metadata: Metadata = {
  title: documentTitle('Ask Jovie'),
  description: story.catalog.title,
  robots: NOINDEX_ROBOTS,
  alternates: { canonical: APP_ROUTES.AI },
  twitter: {
    site: COMPANY_IDENTITY.xHandle,
    creator: COMPANY_IDENTITY.xHandle,
  },
};
const owner = 'apps/web/app/(marketing)/ai/page.tsx';
export default function AiPage() {
  return (
    <div className='feature-story story-ask system-b-onboarding-chat'>
      <section className='story-hero'>
        <MarketingWords
          hero
          headingId='ask-title'
          title={story.title}
          support={story.support}
        />
        <ArtistStoryClaim />
        <p className='story-plan'>{story.plan}</p>
        <MarketingPhoneFrame className='story-chat'>
          {/* Real ThreadView, ChatMessage and ChatInput at 390px @2x. The
              marketing preview never opens a live session or listens for audio. */}
          <ImageryStage
            unoptimized
            priority
            width={660}
            height={1322}
            src='/img/artist-story/night-ferry-chat.webp'
            alt={[
              story.thread,
              story.prompt,
              story.draft,
              story.followUp,
              story.revision,
              story.composer,
            ].join(' ')}
          />
        </MarketingPhoneFrame>
      </section>
      <MarketingFeatureWide
        headingId='ask-work'
        owner={owner}
        {...story.catalog}
      >
        <div className='story-panel'>
          {['Night Ferry', 'Glass Coast', 'Paper Satellites'].map(label => {
            const id = label.toLowerCase().replace(' ', '-');
            const item = {
              kind: 'entity',
              entity: {
                kind: 'release',
                id,
                label,
                thumbnail: `/img/demo-artists/ivo-lindqvist/${id}.webp`,
                meta: { kind: 'release', subtitle: 'Ivo Lindqvist' },
              },
            } as const;
            return (
              <div key={id} className='story-row'>
                <RowVisual item={item} />
                <RowBody item={item} />
              </div>
            );
          })}
        </div>
      </MarketingFeatureWide>
      <MarketingFeatureWide
        headingId='ask-review'
        owner={owner}
        {...story.review}
      >
        <div className='story-panel' inert>
          <ProfileEditPreviewCard
            profileId='ivo-lindqvist'
            preview={{
              field: 'bio',
              fieldLabel: 'Bio',
              currentValue: 'Ivo Lindqvist',
              newValue: story.reviewDraft,
            }}
          />
        </div>
      </MarketingFeatureWide>
      <section className='story-end'>
        <ImageryStage
          className='story-lights'
          unoptimized
          width={640}
          height={640}
          src='/img/artist-story/rainy-window-pink.webp'
          alt=''
        />
        <MarketingWords headingId='ask-close' {...story.close} />
        <ArtistStoryClaim />
      </section>
    </div>
  );
}

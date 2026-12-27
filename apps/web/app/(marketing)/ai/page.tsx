import '@/styles/system-b-app.css';
import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChatMessage } from '@/components/jovie/components/ChatMessage';
import { RowBody, RowVisual } from '@/components/jovie/components/picker-rows';
import {
  MarketingFeatureWide,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { APP_ROUTES } from '@/constants/routes';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import {
  CLAIM_PROFILE,
  ASK_STORY as story,
} from '@/data/marketing/artistStories';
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
const reviewMessage = {
  role: 'assistant' as const,
  parts: [{ type: 'text' as const, text: story.reviewDraft }],
};
export default function AiPage() {
  const action = (
    <div className='story-action'>
      <Button asChild size='marketing'>
        <Link href={APP_ROUTES.START}>{CLAIM_PROFILE}</Link>
      </Button>
    </div>
  );
  return (
    <div className='feature-story story-ask system-b-onboarding-chat'>
      <section className='story-hero'>
        <MarketingWords
          hero
          headingId='ask-title'
          title={story.title}
          support={story.plan}
        />
        {action}
        <div className='story-panel'>
          {[story.prompt, story.draft, story.followUp, story.revision].map(
            (text, index) => (
              <ChatMessage
                key={text}
                id={`pitch-${index}`}
                role={index % 2 === 0 ? 'user' : 'assistant'}
                parts={[{ type: 'text', text }]}
                skipEntrance
                showAssistantActions={false}
              />
            )
          )}
        </div>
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
        <div className='story-panel'>
          <ChatMessage id='pitch-review' {...reviewMessage} skipEntrance />
        </div>
      </MarketingFeatureWide>
      <section className='story-end'>
        <MarketingWords headingId='ask-close' {...story.close} />
        {action}
      </section>
    </div>
  );
}

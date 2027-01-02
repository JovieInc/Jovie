import { Button } from '@jovie/ui';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { RealCapture } from '@/components/homepage/v3/RealCapture';
import { ImageryStage } from '@/components/marketing/ImageryStage';
import {
  MarketingFeatureWide,
  MarketingPhoneFrame,
  MarketingWords,
} from '@/components/marketing/MarketingFeatureLayouts';
import { MarketingCtaSection } from '@/components/site/MarketingCtaSection';
import { ABOUT_COPY, ABOUT_FAQ_ITEMS } from '@/data/aboutCopy';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { MARKETING_CTA_INTENTS } from '@/data/marketingCtaIntents';
import './AboutPageContent.css';

export { ABOUT_FAQ_ITEMS };

const OWNER = 'apps/web/components/organisms/AboutPageContent.tsx';
const SKY = '/img/demo-artists/ivo-lindqvist/backdrops/about-sky';

function ClaimButton({ source }: Readonly<{ source: string }>) {
  const { label, href } = MARKETING_CTA_INTENTS.claimProfile;
  return (
    <Button asChild size='marketing' variant='primary'>
      <Link
        href={href}
        prefetch={false}
        data-analytics-event='about_footer_cta_start'
        data-analytics-source={source}
      >
        {label}
      </Link>
    </Button>
  );
}

export function AboutPageContent() {
  const { see, own, made, contact, close } = ABOUT_COPY;
  return (
    <div className='about-story marketing-hero-dock' data-accent='ion'>
      <section
        aria-labelledby='about-title'
        data-testid='marketing-section-hero'
        data-marketing-variant='left-none'
        data-marketing-owner={OWNER}
        className='about-hero'
      >
        <div aria-hidden className='about-hero__sky'>
          <ImageryStage
            src={`${SKY}.webp`}
            alt=''
            fill
            preload
            sizes='100vw'
            className='about-hero__wide'
          />
          <ImageryStage
            src={`${SKY}-phone.webp`}
            alt=''
            fill
            preload
            sizes='100vw'
            className='about-hero__tall'
          />
        </div>
        <MarketingWords
          hero
          headingId='about-title'
          title={ABOUT_COPY.headline}
          support={ABOUT_COPY.support}
        />
      </section>

      <div className='about-see'>
        <MarketingFeatureWide
          owner={OWNER}
          section='feature-split'
          headingId='about-see'
          title={see.title}
          support={see.body}
        >
          <MarketingPhoneFrame className='about-phone'>
            <RealCapture capture='profile' />
          </MarketingPhoneFrame>
        </MarketingFeatureWide>
      </div>

      <section
        data-testid='marketing-section-content-prose'
        data-marketing-variant='article-body'
        data-marketing-owner={OWNER}
        className='about-facts'
      >
        {[
          { id: 'about-own', ...own },
          { id: 'about-made', ...made },
        ].map(fact => (
          <MarketingWords
            key={fact.id}
            headingId={fact.id}
            title={fact.title}
            support={fact.body}
          />
        ))}
        <div>
          <MarketingWords
            headingId='about-contact'
            title={contact.title}
            support={contact.body}
          />
          <a href={`mailto:${contact.email}`} className='about-email'>
            {contact.email}
          </a>
        </div>
        <details className='about-more'>
          <summary>
            {ABOUT_COPY.questionsLabel}
            <ChevronDown aria-hidden size={16} strokeWidth={1.5} />
          </summary>
          <dl>
            {ABOUT_FAQ_ITEMS.map(item => (
              <div key={item.question}>
                <dt>{item.question}</dt>
                <dd>{item.answer}</dd>
              </div>
            ))}
          </dl>
          <ul>
            {ABOUT_COPY.related.map(link => (
              <li key={link.href}>
                <Link href={link.href} prefetch={false}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      </section>

      <MarketingCtaSection
        className='story-close about-close'
        aria-labelledby='about-close'
        sectionVariant='final-single-claim'
        data-marketing-owner={OWNER}
        data-pen-contract={MARKETING_PEN_CONTRACT_IDS.section.cta}
      >
        <MarketingWords
          headingId='about-close'
          title={close.title}
          support={close.body}
        />
        <ClaimButton source='about_page_footer' />
      </MarketingCtaSection>
    </div>
  );
}

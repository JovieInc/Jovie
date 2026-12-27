import {
  MarketingFeatureClosing,
  MarketingFeatureHero,
  MarketingPageShell,
  MarketingRouteLink,
} from '@/components/marketing';
import { DspServiceIconSprite } from '@/components/marketing/DspServiceIconSprite';
import {
  getSmartLinksPageWords,
  LIVE_EXAMPLE_HREF,
  SMART_LINKS_PAGE_COPY,
  SMART_LINKS_SHOW_DRAFTS,
} from '@/data/marketing/smartLinksPageCopy';
import { getSmartLinkCreateIntent } from '@/data/marketingCtaIntents';
import { getSmartLinksHeroCopy } from '@/data/smartLinksHeroCopy';
import { isCodeFlagEnabled } from '@/lib/flags/code-flags';
import { SmartLinksDemo } from './SmartLinksDemo';
import { SmartLinksReleaseProvider } from './SmartLinksRelease';
import { SmartLinksRoutePlaces } from './SmartLinksRoute';
import { SmartLinksSections } from './SmartLinksSections';
import {
  SMART_LINKS_CLOSING_COVER,
  SMART_LINKS_LEAD_ADDRESS,
  SMART_LINKS_SERVICES,
} from './smartLinksDemoReleases';

const OWNER = 'apps/web/app/(marketing)/smart-links/SmartLinksLanding.tsx';
/** Every glyph the page draws, each written once (DspServiceIconUse). */
const SMART_LINKS_SPRITE_PROVIDERS = SMART_LINKS_SERVICES.map(
  service => service.id
);

/**
 * /smart-links on the shared feature layouts (JOV-17951, 22:01 UTC
 * drawings, shared in JovieInc/Jovie PR 29806): the route opening (the link, the live dial in one
 * phone, the apps), then release day, the remembered app, every release,
 * and the closing cover. No questions section. Only the dial and its places
 * run in the browser.
 */
export function SmartLinksLanding({
  drafts = SMART_LINKS_SHOW_DRAFTS,
}: Readonly<{
  /** Draft words for review (Storybook, screenshots); never live yet. */
  drafts?: boolean;
}>) {
  const hero = getSmartLinksHeroCopy(
    isCodeFlagEnabled('MARKETING_GENERIC_CREATOR_NAV')
  );
  const words = getSmartLinksPageWords(
    {
      heroTitle: hero.title,
      heroSupport: hero.intro,
      closingTitle: hero.ctaTitle,
      closingSupport: hero.ctaBody,
    },
    SMART_LINKS_SERVICES.map(service => service.label),
    drafts
  );
  const createSmartLink = getSmartLinkCreateIntent();

  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <DspServiceIconSprite providers={SMART_LINKS_SPRITE_PROVIDERS} />
      <SmartLinksReleaseProvider>
        <MarketingFeatureHero
          kind='route'
          headingId='smart-links-title'
          owner={OWNER}
          title={words.hero.title}
          support={words.hero.support}
          primaryCta={createSmartLink}
          quietLink={{
            href: LIVE_EXAMPLE_HREF,
            label: SMART_LINKS_PAGE_COPY.liveExampleLabel,
            prefetch: false,
          }}
          mediaTestId='smart-links-stage'
          routeLink={
            <MarketingRouteLink
              address={SMART_LINKS_LEAD_ADDRESS}
              testId='smart-links-route-source'
            />
          }
          routePlaces={<SmartLinksRoutePlaces />}
        >
          <SmartLinksDemo />
        </MarketingFeatureHero>
      </SmartLinksReleaseProvider>

      <SmartLinksSections words={words} />

      <MarketingFeatureClosing
        headingId='smart-links-cta'
        owner={OWNER}
        title={words.closing.title}
        primaryCta={createSmartLink}
        coverSrc={SMART_LINKS_CLOSING_COVER}
      />
    </MarketingPageShell>
  );
}

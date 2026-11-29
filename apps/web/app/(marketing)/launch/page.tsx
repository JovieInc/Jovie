import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  Bell,
  Check,
  Contact,
  FileText,
  Music2,
  Play,
  QrCode,
  Radio,
  Sparkles,
  Ticket,
  X,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { MarketingContainer, MarketingPageShell } from '@/components/marketing';
import { MarketingPhoneImage } from '@/components/marketing/MarketingPhoneImage';
import { MarketingScreenshot } from '@/components/marketing/MarketingScreenshot';
import { APP_NAME, BASE_URL, LEGAL_ENTITY_NAME } from '@/constants/app';
import { APP_ROUTES, PUBLIC_ENTRY_HREF } from '@/constants/routes';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import { AuthRedirectHandler } from '@/features/home/AuthRedirectHandler';
import {
  buildOrganizationSchema,
  buildSoftwareSchema,
  buildWebsiteSchema,
} from '@/lib/constants/schemas';
import { publicEnv } from '@/lib/env-public';

// Marketing pages must remain fully static.
export const revalidate = false;

export async function generateMetadata(): Promise<Metadata> {
  const title = `${APP_NAME} — Your Entire Music Career. One Intelligent Link.`;
  const description =
    'Paste your Spotify. Jovie imports your discography, creates smart links for every release, and builds a link-in-bio that turns listeners into fans you actually own.';
  const keywords = [
    'link in bio',
    'linktree alternative',
    'artist link in bio',
    'music link in bio',
    'smart links',
    'music smart links',
    'spotify link in bio',
    'apple music link',
    'youtube music link',
    'music promotion',
    'artist profile',
    'music marketing',
    'streaming links',
    'fan engagement',
    'email subscribers',
    'sms marketing',
    'fan conversion',
    'pre-save links',
    'ai music tools',
    'music career',
    'indie artist tools',
  ];

  return {
    title,
    description,
    keywords,
    authors: [{ name: APP_NAME, url: BASE_URL }],
    creator: APP_NAME,
    publisher: APP_NAME,
    category: 'Music',
    classification: 'Business',
    formatDetection: { email: false, address: false, telephone: false },
    metadataBase: new URL(BASE_URL),
    alternates: {
      canonical: APP_ROUTES.LAUNCH,
      languages: { 'en-US': APP_ROUTES.LAUNCH },
    },
    openGraph: {
      type: 'website',
      locale: 'en_US',
      url: `${BASE_URL}${APP_ROUTES.LAUNCH}`,
      title,
      description,
      siteName: APP_NAME,
      images: [
        {
          url: `${BASE_URL}/og/default.png`,
          secureUrl: `${BASE_URL}/og/default.png`,
          width: 1200,
          height: 630,
          alt: `${APP_NAME} - Your Entire Music Career. One Intelligent Link.`,
          type: 'image/png',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [
        {
          url: `${BASE_URL}/og/default.png`,
          alt: `${APP_NAME} - Your Entire Music Career. One Intelligent Link.`,
          width: 1200,
          height: 630,
        },
      ],
    },
    robots: {
      index: true,
      follow: true,
      nocache: false,
      googleBot: {
        index: true,
        follow: true,
        noimageindex: false,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    verification: {
      google: publicEnv.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
    },
    other: {
      'msvalidate.01': publicEnv.NEXT_PUBLIC_BING_SITE_VERIFICATION ?? '',
      'yandex-verification':
        publicEnv.NEXT_PUBLIC_YANDEX_SITE_VERIFICATION ?? '',
      'p:domain_verify': publicEnv.NEXT_PUBLIC_PINTEREST_VERIFICATION ?? '',
    },
  };
}

const WEBSITE_SCHEMA = buildWebsiteSchema({
  alternateName: 'Jovie Link in Bio',
  description:
    'Notify fans automatically and direct every visitor to the right listening destination with one focused profile.',
});

const SOFTWARE_SCHEMA = buildSoftwareSchema(
  'An AI-powered operating system for indie artists — smart links, link-in-bio, fan notifications, and AI assistant in one platform.'
);

const ORGANIZATION_SCHEMA = buildOrganizationSchema({
  legalName: LEGAL_ENTITY_NAME,
  description:
    'An AI-powered operating system for indie artists — smart links, link-in-bio, fan notifications, and AI assistant in one platform.',
});

const PLATFORM_LOGOS = [
  'Spotify',
  'Apple Music',
  'YouTube Music',
  'Tidal',
  'Amazon Music',
  'Deezer',
  'SoundCloud',
  'Audiomack',
] as const;

const PILLARS = [
  {
    // ui-casing-allow: figure index (Found === Expected)
    label: 'Fig 0.1',
    title: 'One-click import',
    body: 'Paste a Spotify URL. Jovie imports your discography, matches every release, and builds the profile automatically.',
  },
  {
    // ui-casing-allow: figure index (Found === Expected)
    label: 'Fig 0.2',
    title: 'AI-native workspace',
    body: 'The assistant is grounded in your catalog, links, streaming context, and fan activity from the first session.',
  },
  {
    // ui-casing-allow: figure index (Found === Expected)
    label: 'Fig 0.3',
    title: 'Owned fan conversion',
    body: 'Every surface pushes toward the useful action: subscribe, listen, pay, book, or contact without extra brand noise.',
  },
] as const;

const PROFILE_FEATURES = [
  { label: '1.1', title: 'Adaptive CTA' },
  { label: '1.2', title: 'Email and SMS notifications' },
  { label: '1.3', title: 'Streaming preference memory' },
  { label: '1.4', title: 'Custom domains' },
] as const;

/**
 * Product visuals on this page are screenshot-catalog captures of real app
 * routes (route, viewport and commit recorded in the catalog manifest), never
 * hand-built imitations of the app. Guarded by
 * tests/unit/marketing/truthful-product-visuals.test.ts.
 */
const LAUNCH_CAPTURES = {
  profile: 'template-profile-live-mobile',
  smartLinks: 'dashboard-release-sidebar-platforms-desktop',
  audience: 'dashboard-audience-desktop',
} as const;

const DEEPLINKS = [
  {
    route: '/pay',
    icon: QrCode,
    body: 'Accept payments from fans with one tap. Print the QR code and put it on your merch table.',
  },
  {
    route: '/tour',
    icon: Ticket,
    body: 'Tour dates stay in sync so fans can find the show and buy the ticket without hunting.',
  },
  {
    route: '/contact',
    icon: Contact,
    body: 'One tidy contact surface for management, booking, publicist, brand deals, and fan mail.',
  },
  {
    route: '/listen',
    icon: Radio,
    body: 'Skip the profile when needed and route straight to the listener preferred music app.',
  },
] as const satisfies ReadonlyArray<{
  route: string;
  icon: LucideIcon;
  body: string;
}>;

const AI_FEATURES = [
  {
    title: 'Spotify Canvas',
    body: 'Turn album art into an upload-ready Canvas loop.',
    icon: Play,
  },
  {
    title: 'Chat editing',
    body: 'Edit profile copy, links, and bio from a grounded chat surface.',
    icon: Sparkles,
  },
  {
    title: 'Impersonation alerts',
    body: 'Watch for fake profiles using your name, likeness, or artwork.',
    icon: Bell,
  },
  {
    title: 'Apple lyrics',
    body: 'Format lyrics for clean submission without manual cleanup.',
    icon: Music2,
  },
  {
    title: 'Press releases',
    body: 'Generate a release narrative from your actual catalog.',
    icon: FileText,
  },
  {
    title: 'Career insights',
    body: 'Ask about streams, growth, and performance in plain language.',
    icon: BarChart3,
  },
] as const satisfies ReadonlyArray<{
  title: string;
  body: string;
  icon: LucideIcon;
}>;

const COMPARISON = [
  {
    label: 'Static Link Stack',
    icon: X,
    items: [
      'Same list for every visitor',
      'Manual smart-link creation',
      'No fan notification path',
      'Third-party branding in the way',
    ],
  },
  {
    label: 'Jovie Free',
    icon: Check,
    items: [
      'Adaptive subscribe or listen CTA',
      'Smart links for every release',
      'Fan notifications built in',
      'Owned brand and profile context',
    ],
  },
] as const satisfies ReadonlyArray<{
  label: string;
  icon: LucideIcon;
  items: readonly string[];
}>;

function SectionIntro({
  headingId,
  eyebrow,
  title,
  body,
}: Readonly<{
  headingId: string;
  eyebrow: string;
  title: string;
  body: string;
}>) {
  return (
    <div className='system-b-launch-section-intro'>
      <p className='system-b-launch-kicker'>{eyebrow}</p>
      <h2
        id={headingId}
        data-wrap='editorial-title'
        className='system-b-launch-section-title text-balance'
      >
        {title}
      </h2>
      <p className='system-b-launch-section-copy'>{body}</p>
    </div>
  );
}

function NumberedFeatureList({
  items,
}: Readonly<{ items: typeof PROFILE_FEATURES }>) {
  return (
    <div className='system-b-launch-mini-grid'>
      {items.map(item => (
        <div key={item.label} className='system-b-launch-mini-feature'>
          <span>{item.label}</span>
          <strong>{item.title}</strong>
        </div>
      ))}
    </div>
  );
}

const LAUNCH_OWNER = 'apps/web/app/(marketing)/launch/page.tsx';

function launchStamp(
  sectionId: string,
  variantId: string,
  occurrenceId?: string
) {
  return {
    'data-testid': `marketing-section-${sectionId}`,
    'data-marketing-owner': LAUNCH_OWNER,
    'data-marketing-variant': variantId,
    ...(occurrenceId ? { 'data-marketing-occurrence': occurrenceId } : {}),
  };
}

export default function LaunchPage() {
  return (
    <MarketingPageShell className='system-b-launch-page'>
      <AuthRedirectHandler />
      <script type='application/ld+json'>{WEBSITE_SCHEMA}</script>
      <script type='application/ld+json'>{SOFTWARE_SCHEMA}</script>
      <script type='application/ld+json'>{ORGANIZATION_SCHEMA}</script>

      <div>
        <section
          aria-labelledby='hero-heading'
          className='system-b-launch-hero marketing-hero-dock relative overflow-hidden'
          {...launchStamp('hero', 'split-screenshot-right')}
        >
          <MarketingContainer width='page' className='relative z-3'>
            <div className='system-b-launch-hero-grid'>
              <div className='system-b-launch-hero-copy'>
                <p className='system-b-launch-kicker'>Launch</p>
                <h1
                  id='hero-heading'
                  className='system-b-launch-hero-title marketing-h1-max-two-lines text-balance'
                >
                  {/* ui-casing-allow: marketing display headline */}
                  Your entire music career. One intelligent link.
                </h1>
                <p className='system-b-launch-hero-lead'>
                  Import Spotify, create smart links for every release, and turn
                  listeners into fans you own.
                </p>
                <p className='system-b-launch-hero-note'>
                  Private launch access. No credit card.
                </p>
                <div className='system-b-launch-hero-actions'>
                  <Link
                    href={PUBLIC_ENTRY_HREF}
                    prefetch={resolveMarketingAuthPrefetch(PUBLIC_ENTRY_HREF)}
                    className='system-b-launch-primary-link'
                  >
                    Request access
                  </Link>
                  <a
                    href='#how-it-works'
                    className='system-b-launch-secondary-link'
                  >
                    See how it works
                  </a>
                </div>
              </div>
              <div
                className='system-b-launch-profile-stage'
                data-testid='launch-profile-stage'
              >
                <MarketingPhoneImage
                  scenarioId={LAUNCH_CAPTURES.profile}
                  altOverride='A Jovie artist profile: name, handle, Get Updates, and the featured release with a Listen now button.'
                  sizes='(min-width: 1024px) 390px, 80vw'
                  priority
                  className='h-auto w-full max-w-sm'
                />
              </div>
            </div>
          </MarketingContainer>
        </section>

        <section
          className='system-b-launch-logo-strip'
          aria-label='Supported Platforms'
          {...launchStamp('logo-cloud', 'platform-reach-row')}
        >
          <MarketingContainer width='page'>
            <ul data-component='platform-logo-strip'>
              {PLATFORM_LOGOS.map(name => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </MarketingContainer>
        </section>

        <section
          id='how-it-works'
          aria-labelledby='thesis-heading'
          className='system-b-launch-section'
          {...launchStamp('feature-grid', '3-large', 'pillars')}
        >
          <MarketingContainer width='page'>
            <div className='system-b-launch-thesis'>
              <h2
                id='thesis-heading'
                data-wrap='editorial-title'
                className='system-b-launch-thesis-title text-balance'
              >
                {/* ui-casing-allow: marketing display headline */}
                Paste one Spotify link. Get smart links, fan notifications, and
                a link-in-bio that converts in seconds.
              </h2>
            </div>
            <div className='system-b-launch-pillar-grid'>
              {PILLARS.map(item => (
                <article key={item.label} className='system-b-launch-pillar'>
                  <span>{item.label}</span>
                  <h3 className='text-balance'>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='profiles-heading'
          className='system-b-launch-section'
          {...launchStamp('feature-split', 'editorial', 'profile')}
        >
          <MarketingContainer width='page'>
            <div className='system-b-launch-two-column'>
              <SectionIntro
                headingId='profiles-heading'
                eyebrow='Profile'
                title='A link-in-bio built to convert, not just display.'
                body='New visitors see the subscribe path. Returning fans see the listen path. Each action keeps the page focused.'
              />
              <div>
                <NumberedFeatureList items={PROFILE_FEATURES} />
              </div>
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='smartlinks-heading'
          className='system-b-launch-section'
          {...launchStamp('feature-split', 'editorial', 'smart-links')}
        >
          <MarketingContainer width='page'>
            <div className='system-b-launch-two-column'>
              <SectionIntro
                headingId='smartlinks-heading'
                eyebrow='Smart links'
                title='Every release, every platform, one link.'
                body='Connect Spotify once. Jovie creates and maintains matched release links across the major DSPs.'
              />
              <div className='min-w-0'>
                <MarketingScreenshot
                  scenarioId={LAUNCH_CAPTURES.smartLinks}
                  altOverride='The Links tab of a release in Jovie, listing Spotify, Apple Music, YouTube Music, Amazon Music and Tidal.'
                  sizes='(min-width: 900px) 640px, 100vw'
                  testId='launch-smart-links-capture'
                />
              </div>
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='deeplinks-heading'
          className='system-b-launch-section'
          {...launchStamp('feature-grid', '4-equal', 'deeplinks')}
        >
          <MarketingContainer width='page'>
            <SectionIntro
              headingId='deeplinks-heading'
              eyebrow='Deeplinks'
              title='One profile. Purpose-built routes for every job.'
              body='Use the same profile system for payments, shows, booking, listening, and direct fan actions.'
            />
            <div className='system-b-launch-deeplink-grid'>
              {DEEPLINKS.map(item => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.route}
                    className='system-b-launch-deeplink'
                  >
                    <span>
                      <Icon aria-hidden='true' />
                    </span>
                    <h3 className='text-balance'>
                      <span>jov.ie/tim</span>
                      {item.route}
                    </h3>
                    <p>{item.body}</p>
                  </article>
                );
              })}
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='ai-heading'
          className='system-b-launch-section'
          {...launchStamp('feature-split', 'editorial', 'ai')}
        >
          <MarketingContainer width='page'>
            <SectionIntro
              headingId='ai-heading'
              eyebrow='AI'
              title='AI that knows your music.'
              body='The assistant works from real catalog, streaming, link, and audience context instead of generic prompt filler.'
            />
            <div className='system-b-launch-feature-grid'>
              {AI_FEATURES.map(item => {
                const Icon = item.icon;
                return (
                  <article key={item.title} className='system-b-launch-feature'>
                    <Icon aria-hidden='true' />
                    <h3 className='text-balance'>{item.title}</h3>
                    <p>{item.body}</p>
                  </article>
                );
              })}
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='audience-heading'
          className='system-b-launch-section'
          {...launchStamp('feature-split', 'editorial', 'audience')}
        >
          <MarketingContainer width='page'>
            <div className='system-b-launch-two-column'>
              <SectionIntro
                headingId='audience-heading'
                eyebrow='Audience'
                title='Know every fan by name.'
                body='Jovie scores every interaction, keeps source attribution visible, and makes export or follow-up a first-class workflow.'
              />
              <div className='min-w-0'>
                <MarketingScreenshot
                  scenarioId={LAUNCH_CAPTURES.audience}
                  altOverride='The Jovie audience table: each fan by email or handle with location, engagement state and when they were last seen, beside the audience funnel.'
                  sizes='(min-width: 900px) 640px, 100vw'
                  testId='launch-audience-capture'
                />
              </div>
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='comparison-heading'
          className='system-b-launch-section'
          {...launchStamp('comparison', 'feature-matrix')}
        >
          <MarketingContainer width='page'>
            <SectionIntro
              headingId='comparison-heading'
              eyebrow='Comparison'
              title='What Jovie gives you for free.'
              body='The profile stops behaving like a parking lot of links and starts behaving like a focused conversion surface.'
            />
            <div className='system-b-launch-comparison'>
              {COMPARISON.map(column => {
                const Icon = column.icon;
                return (
                  <article key={column.label}>
                    <h3 className='text-balance'>{column.label}</h3>
                    <ul>
                      {column.items.map(item => (
                        <li key={item}>
                          <Icon aria-hidden='true' />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>
          </MarketingContainer>
        </section>

        <section
          aria-labelledby='cta-heading'
          className='system-b-launch-final'
          {...launchStamp('cta', 'final-dual-path')}
        >
          <MarketingContainer width='page'>
            <h2
              id='cta-heading'
              data-wrap='editorial-title'
              className='text-balance'
            >
              {/* ui-casing-allow: marketing display headline */}
              Your music deserves better than a stack of links.
            </h2>
            <div>
              <Link
                href={PUBLIC_ENTRY_HREF}
                prefetch={resolveMarketingAuthPrefetch(PUBLIC_ENTRY_HREF)}
              >
                Request access
              </Link>
              <a href='mailto:hello@jov.ie'>Contact us</a>
            </div>
          </MarketingContainer>
        </section>
      </div>
    </MarketingPageShell>
  );
}

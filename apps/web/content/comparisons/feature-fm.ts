import type { ComparisonData } from './types';

export const featureFmComparison: ComparisonData = {
  slug: 'feature-fm',
  competitor: 'Feature.fm',
  title: 'Jovie vs Feature.fm for indie artists',
  metaDescription:
    'Independent artist releasing on Spotify and Apple Music: compare Jovie and Feature.fm for smart links, bio links, email capture, and pre-release pages.',
  heroHeadline: 'Jovie vs Feature.fm for indie artists',
  heroSubheadline:
    'If you are an independent artist releasing a single and need one link for Spotify and Apple Music plus a public page fans can return to, claim a Jovie profile. Feature.fm publishes smart links, pre-saves, and bio links across Free and paid plans; Jovie centers a free claimable artist profile with release smart links and audience capture.',
  heroImage: {
    src: '/images/hero/compare-feature-fm.webp',
    alt: 'An abstract field of deep teal light against black.',
  },
  features: [
    {
      name: 'Smart links for releases',
      jovie: true,
      competitor: true,
      note: 'Both publish one link that sends listeners to streaming services',
      claimIds: ['jovie.smart-links', 'feature-fm.smart-links'],
    },
    {
      name: 'Artist profile or bio link',
      jovie: true,
      competitor: true,
      note: 'Jovie publishes a claimable artist profile; Feature.fm publishes Artist Bio Links',
      claimIds: ['jovie.public-profile', 'feature-fm.bio-links'],
    },
    {
      name: 'Pre-save / pre-release page',
      jovie: false,
      competitor: true,
      note: 'Jovie runs a countdown page with update sign-ups and no native Spotify or Apple Music pre-save; Feature.fm publishes Pre-Save Links',
      claimIds: ['jovie.pre-save', 'feature-fm.pre-save'],
    },
    {
      name: 'Email collection',
      jovie: true,
      competitor: true,
      note: 'Jovie includes audience capture on the profile; Feature.fm plans document email collection with access limits by plan',
      claimIds: ['jovie.contact-collection', 'feature-fm.email-collection'],
    },
    {
      name: 'Analytics',
      jovie: true,
      competitor: true,
      note: 'Jovie advanced analytics require enrollment; Feature.fm lists Analytics on its product pages',
      claimIds: ['jovie.analytics', 'feature-fm.analytics'],
    },
    {
      name: 'Free access option',
      jovie: true,
      competitor: true,
      note: 'Jovie offers a free public profile; Feature.fm publishes a Free plan plus paid Artist plans with a Pro trial',
      claimIds: ['jovie.free-profile', 'feature-fm.plans'],
    },
  ],
  faq: [
    {
      question:
        'I am releasing a single next month. Should I use Jovie or Feature.fm?',
      answer:
        'Use Jovie when you want a free public artist profile and one release smart link fans can share after the drop. Use Feature.fm when you need its Pre-Save Links to add the release to a streaming library before the date; Jovie only counts down and collects update sign-ups.',
      claimIds: [
        'jovie.public-profile',
        'jovie.smart-links',
        'jovie.pre-save',
        'jovie.free-profile',
        'feature-fm.pre-save',
        'feature-fm.smart-links',
        'feature-fm.plans',
      ],
    },
    {
      question: 'Does Feature.fm give me a link-in-bio page?',
      answer:
        'Yes. Feature.fm publishes Artist Bio Links described as a single Link in Bio for your content. Jovie publishes a claimable public artist profile with the same job: one URL for music, socials, and audience capture.',
      claimIds: [
        'feature-fm.bio-links',
        'jovie.public-profile',
        'jovie.contact-collection',
      ],
    },
    {
      question: 'Can I collect fan emails from the music link?',
      answer:
        'Yes on both. Jovie includes audience capture on the public profile. Feature.fm plans document collecting emails on links, with plan limits on how many emails you can access.',
      claimIds: ['jovie.contact-collection', 'feature-fm.email-collection'],
    },
    {
      question: 'How do Feature.fm plans compare with Jovie pricing?',
      answer:
        'Jovie publishes a free public profile with audience capture; paid capabilities have separate access terms. Feature.fm publishes Free, Basic Artist, Artist, and Pro Artist plans, including a 7-day Pro Artist trial when you choose a paid plan. Check both pricing pages before you switch.',
      claimIds: ['jovie.free-profile', 'jovie.pricing', 'feature-fm.plans'],
    },
  ],
  bottomLine:
    'Independent artists who want a free claimable profile and release smart links should start on Jovie. Artists who need Feature.fm Pre-Save Links into Spotify or Apple Music libraries should keep that workflow on Feature.fm, or run both until the release date.',
  claimIds: [
    'jovie.public-profile',
    'jovie.smart-links',
    'jovie.free-profile',
    'jovie.pre-save',
    'feature-fm.smart-links',
    'feature-fm.pre-save',
    'feature-fm.bio-links',
    'feature-fm.plans',
  ],
};

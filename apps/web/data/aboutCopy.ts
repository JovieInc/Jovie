import { APP_ROUTES } from '@/constants/routes';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';

/**
 * /about copy. A general company page (MKT-D16): no segment language, no
 * founder biography (Tim, 2026-10-26). Every sentence is a plain fact that an
 * answer engine can lift whole. The one-sentence definition is derived from
 * COMPANY_IDENTITY.seoDescription so there is a single source of truth.
 */
export const ABOUT_FACTS = {
  founder: 'Tim White',
  operator: 'Jovie Technology Inc.',
  city: 'Los Angeles, California',
  supportEmail: COMPANY_IDENTITY.supportEmail,
  supportPath: '/support',
  /**
   * Verified identity links only (checked 2026-10-26). The GitHub organization
   * exists and links back to jov.ie. The founder channel is linked from the
   * live jov.ie/tim profile. The X handle is the canonical one from companyIdentity.
   */
  organizationSameAs: [
    'https://github.com/JovieInc',
    `https://x.com/${COMPANY_IDENTITY.xHandle.replace(/^@/, '')}`,
  ],
  founderSameAs: ['https://www.youtube.com/@timwhite'],
} as const;

export const ABOUT_COPY = {
  headline: 'Easy to find. Easy to reach.',
  metadataTitle: 'About Jovie',
  metadataDescription: `Jovie is a public profile that makes any creator easy to find and easy to reach, for people and for agents. Founded by ${ABOUT_FACTS.founder}. Based in Los Angeles.`,
  openGraphDescription: `Jovie is a public profile that makes any creator easy to find and easy to reach. Founded by ${ABOUT_FACTS.founder}.`,
  organizationDescription: COMPANY_IDENTITY.definition,
  keywords: [
    'Jovie',
    'what is Jovie',
    'Jovie Technology Inc.',
    'public profile',
  ],
  support: 'Jovie gives people who make things a page of their own.',
  see: {
    title: 'What people see.',
    body: 'Your work first, then your shows and how to reach you.',
  },
  own: {
    title: 'A page that’s yours.',
    body: 'No feed decides who sees it. Anyone with your link does.',
  },
  made: {
    title: 'Made in Los Angeles.',
    body: `Founded by ${ABOUT_FACTS.founder}.`,
  },
  contact: {
    title: 'Write to us.',
    body: 'A question, an idea or something broken.',
    email: ABOUT_FACTS.supportEmail,
  },
  close: {
    title: 'Claim your name.',
    body: 'Your profile is free.',
  },
  questionsLabel: 'Questions about the company',
  related: [
    { label: 'Product', href: APP_ROUTES.PRODUCT },
    { label: 'Pricing', href: APP_ROUTES.PRICING },
    { label: 'Changelog', href: APP_ROUTES.CHANGELOG },
    { label: 'Support', href: ABOUT_FACTS.supportPath },
  ],
} as const;

export const ABOUT_FAQ_ITEMS = [
  {
    question: 'What is Jovie?',
    answer:
      'Jovie is a public profile for any creator, at jov.ie. It makes you easy to find and easy to reach, for people and for agents.',
  },
  {
    question: 'Who founded Jovie?',
    answer: `Jovie was founded by ${ABOUT_FACTS.founder}.`,
  },
  {
    question: 'Where is Jovie based?',
    answer: `Jovie is operated by ${ABOUT_FACTS.operator}, based in ${ABOUT_FACTS.city}.`,
  },
  {
    question: 'How do I contact Jovie?',
    answer: `Email ${ABOUT_FACTS.supportEmail} or visit jov.ie${ABOUT_FACTS.supportPath}.`,
  },
  {
    question: 'Is Jovie free?',
    answer:
      'Yes. You can create a Jovie profile for free. Paid plans are listed at jov.ie/pricing.',
  },
  {
    question: 'Is Jovie related to Jovie childcare?',
    answer:
      'No. Jovie at jov.ie is a separate company from the childcare franchise at jovie.com.',
  },
] as const;

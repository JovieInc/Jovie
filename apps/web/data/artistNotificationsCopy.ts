import { APP_ROUTES } from '@/constants/routes';
import { AUDIENCE_GROWTH_DAYS } from '@/lib/audience/overview';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import type {
  ArtistProfileCaptureVisualCopy,
  ArtistProfileLandingCopy,
} from './artistProfileCopy';

/** One door: every marketing CTA claims a page; the trial is in-app only. */
const CLAIM_HREF = APP_ROUTES.START;

export interface ArtistNotificationsLandingCopy {
  readonly seo: {
    readonly title: string;
    readonly description: string;
  };
  readonly hero: {
    readonly headline: string;
    readonly subhead: string;
    readonly quietLinkLabel: string;
    readonly primaryCtaLabel: string;
    readonly primaryCtaHref: string;
    readonly floatingCards: readonly {
      readonly id: string;
      readonly kind: 'capture' | 'subscribe' | 'email' | 'click' | 'outcome';
      readonly title: string;
      readonly detail?: string;
    }[];
  };
  readonly capture: ArtistProfileCaptureVisualCopy;
  readonly story: Record<
    'email' | 'confirm' | 'countdown' | 'audience' | 'close',
    { readonly title: string; readonly support: string }
  >;
  readonly benefits: {
    readonly headline: string;
    readonly body: string;
  };
  readonly specWall: ArtistProfileLandingCopy['specWall'];
  readonly faq: ArtistProfileLandingCopy['faq'];
  readonly finalCta: ArtistProfileLandingCopy['finalCta'] & {
    readonly ctaHref: string;
  };
}

export const ARTIST_NOTIFICATIONS_COPY = {
  seo: {
    title: 'Email sign-up for your audience',
    description:
      'Let people sign up by email on your Jovie profile, and see how many join.',
  },
  hero: {
    headline: 'Keep the people who find you.',
    subhead: 'They leave an email, and your audience grows.',
    quietLinkLabel: 'See how it works',
    primaryCtaLabel: 'Claim Your Profile',
    primaryCtaHref: CLAIM_HREF,
    floatingCards: [
      {
        id: 'capture',
        kind: 'capture',
        title: 'Alex signed up on your profile.',
      },
      {
        id: 'subscribe',
        kind: 'subscribe',
        title: 'Get Alerts',
        detail: 'you@email.com',
      },
      {
        id: 'email',
        kind: 'email',
        title: 'Alex got a link by email.',
      },
      {
        id: 'click',
        kind: 'click',
        title: 'Alex opened the release on Spotify.',
      },
      {
        id: 'outcome',
        kind: 'outcome',
        title: 'Alex opened tickets for your Brooklyn show.',
      },
    ],
  },
  story: {
    email: {
      title: 'Nothing to install.',
      support: 'No password, and no code to type.',
    },
    confirm: {
      title: 'One more tap.',
      support: 'They confirm from their inbox first.',
    },
    countdown: {
      title: 'Before the song is out.',
      support: `With ${PRO_PLAN_DISPLAY_NAME}, the countdown takes emails, too.`,
    },
    audience: {
      title: 'Your audience, counted.',
      support: `See your total today and first visits in the last ${AUDIENCE_GROWTH_DAYS} days.`,
    },
    close: {
      title: 'Start your list.',
      support: 'Profile email sign-up is free on every plan.',
    },
  },
  capture: {
    headline: 'Your audience, counted.',
    subhead:
      'The Audience screen shows how many people you have and how many joined in the last 30 days.',
    body: 'People sign up on your profile. You see your audience in Jovie.',
    action: {
      title: 'Get Alerts',
      detail: 'Sign up with your email.',
      ctaLabel: 'Get Alerts',
      confirmedLabel: 'You’re on the list',
    },
    notification: {
      appName: 'Jovie',
      timeLabel: 'now',
      title: 'Email confirmed',
      detail: 'Alex tapped Turn On Alerts.',
    },
    audienceRails: [
      [
        {
          id: 'spotify-jason-la',
          icon: 'spotify',
          sentence: 'Jason in LA opened the latest release on Spotify.',
        },
        {
          id: 'email-brian',
          icon: 'email',
          sentence: 'Brian M subscribed after the show.',
        },
        {
          id: 'shows-london-o2',
          icon: 'shows',
          sentence: 'Ava in London saved the next O2 date.',
        },
        {
          id: 'qr-berlin-flyer',
          icon: 'qr',
          sentence: 'Mika in Berlin scanned the tour flyer.',
        },
      ],
      [
        {
          id: 'apple-tokyo',
          icon: 'apple',
          sentence: 'Kenji in Tokyo tapped through to Apple Music.',
        },
        {
          id: 'youtube-sao-paulo',
          icon: 'youtube',
          sentence: 'Luana in Sao Paulo watched the release clip.',
        },
        {
          id: 'subscribe-maya-notifications',
          icon: 'subscribe',
          sentence: 'Maya signed up on the profile.',
        },
        {
          id: 'spotify-amelia-london',
          icon: 'spotify',
          sentence: 'Amelia in London saved the profile for later.',
        },
      ],
      [
        {
          id: 'shows-chicago',
          icon: 'shows',
          sentence: 'Marcus in Chicago checked the nearby date.',
        },
        {
          id: 'qr-miami-sticker',
          icon: 'qr',
          sentence: 'Sofia in Miami scanned the merch-table sticker.',
        },
        {
          id: 'email-nina',
          icon: 'email',
          sentence: 'Nina P confirmed email updates.',
        },
        {
          id: 'pay-diego-support',
          icon: 'pay',
          sentence: 'Diego supported at the merch table and stayed connected.',
        },
      ],
    ],
  },
  benefits: {
    headline: 'Sign-up sits beside your music.',
    body: 'Your profile shows your latest release with a Get Alerts button. Put its link anywhere you share your music.',
  },
  specWall: {
    headline: 'People pick their music service.',
    subhead:
      'Each release that is out gets its own page, with a link to every service Jovie has matched.',
  },
  faq: {
    headline: 'Frequently Asked Questions',
    items: [
      {
        question: 'How do people sign up?',
        answer:
          'They tap Get Alerts, enter their email, open the link, then tap Turn On Alerts.',
      },
      {
        question: 'Does Jovie send my audience release or show alerts?',
        answer:
          'No. Jovie collects sign-ups and shows you your audience. It does not send release or show alerts.',
      },
      {
        question: 'What can I see about my audience?',
        answer:
          'You see how many people you have, how many joined in the last 30 days, and how many visitors stayed anonymous.',
      },
      {
        question: 'Can I see the email address of someone who signs up?',
        answer:
          'Only if they choose to share it with you. Sharing is off when they sign up, and they can turn it off again later.',
      },
      {
        question: 'Do I need a paid plan?',
        answer: 'No. Email sign-up and the Audience screen are both on Free.',
      },
    ],
  },
  finalCta: {
    headline: 'Give people a place to sign up.',
    subhead: 'Claim your profile and share the link. Email sign-up is on Free.',
    ctaLabel: 'Claim Your Profile',
    signature: 'jov.ie/you',
    ctaHref: CLAIM_HREF,
  },
} as const satisfies ArtistNotificationsLandingCopy;

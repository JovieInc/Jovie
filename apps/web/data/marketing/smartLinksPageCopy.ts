import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';

/** The live example smart link the page and the dial open. */
export const LIVE_EXAMPLE_HREF = '/tim/never-say-a-word?noredirect=1';

/** /smart-links marketing copy (copy-in-data; not raw JSX literals). */
export const SMART_LINKS_PAGE_COPY = {
  metadata: {
    title: 'Smart Links',
    description:
      'One release link that opens in the listener’s chosen app, with services sorted by country. Explore the haptic streaming dial and create a Smart Link on your Jovie profile.',
  },
  liveExampleLabel: 'Open the live example',
  demoArtistName: FEATURE_DEMO_RELEASE.artist,
  placesLabel: 'Apps on this link',
  listenLabel: 'Listen',
  /** Captions inside the section proofs. */
  labels: {
    coverShown: 'Cover shown',
    out: 'Out',
    firstLink: 'First link',
    laterLinks: 'Later links',
    openedIn: (app: string) => `In ${app}`,
    connected: 'Connected',
    catalogList: 'Releases, each with its own link',
  },
} as const;

/**
 * Draft words for /smart-links (JOV-17951, 22:01 UTC drawings). They render
 * in Storybook and review screenshots only, until Tim approves them; the
 * live page keeps the approved words below. Turn this on in the same change
 * that records his yes.
 */
export const SMART_LINKS_SHOW_DRAFTS = false;

/** Section titles Tim kept on 2026-12-24; these render live. */
const APPROVED_SECTION_TITLES = {
  overTime: 'One link, all the way to release day.',
  remembers: 'Jovie remembers their app.',
  everyRelease: 'Every release gets its own link.',
} as const;

export const SMART_LINKS_DRAFT_COPY = {
  hero: {
    title: 'Send one link. Listeners pick their app.',
    /** Names come from the service registry, so they stay exact. */
    support: (services: readonly string[]) =>
      `${services.join(', ')} and more.`,
  },
  overTimeSupport: 'Set the dates once, and the page changes by itself.',
  signUp: {
    title: 'Listeners can sign up before it’s out.',
    support: 'They leave an email on the countdown and join your audience.',
  },
  remembersSupport:
    'In the same browser, your next links skip the page and open there.',
  everyReleaseSupport:
    'Connect Spotify, and Jovie makes them for you, with each app it finds the release on.',
  closing: { title: 'Start with the releases you have.' },
} as const;

type SectionWords = Readonly<{ title: string; support?: string }>;

export interface SmartLinksPageWords {
  readonly hero: Readonly<{ title: string; support: string }>;
  readonly overTime: SectionWords;
  /** Only with drafts: waits on the rounded sign-up drawer. */
  readonly signUp: SectionWords | null;
  readonly remembers: SectionWords;
  readonly everyRelease: SectionWords;
  readonly closing: SectionWords;
}

/**
 * The words /smart-links renders. Approved: the hero and closing words in
 * use today, and the three kept section titles. Drafts add everything else.
 */
export function getSmartLinksPageWords(
  approved: Readonly<{
    heroTitle: string;
    heroSupport: string;
    closingTitle: string;
    closingSupport: string;
  }>,
  /** Service names for the draft hero line, in the dial's order. */
  services: readonly string[],
  drafts = SMART_LINKS_SHOW_DRAFTS
): SmartLinksPageWords {
  if (!drafts) {
    return {
      hero: { title: approved.heroTitle, support: approved.heroSupport },
      overTime: { title: APPROVED_SECTION_TITLES.overTime },
      signUp: null,
      remembers: { title: APPROVED_SECTION_TITLES.remembers },
      everyRelease: { title: APPROVED_SECTION_TITLES.everyRelease },
      closing: {
        title: approved.closingTitle,
        support: approved.closingSupport,
      },
    };
  }
  const draft = SMART_LINKS_DRAFT_COPY;
  return {
    hero: {
      title: draft.hero.title,
      support: draft.hero.support(services.slice(0, 3)),
    },
    overTime: {
      title: APPROVED_SECTION_TITLES.overTime,
      support: draft.overTimeSupport,
    },
    signUp: draft.signUp,
    remembers: {
      title: APPROVED_SECTION_TITLES.remembers,
      support: draft.remembersSupport,
    },
    everyRelease: {
      title: APPROVED_SECTION_TITLES.everyRelease,
      support: draft.everyReleaseSupport,
    },
    closing: draft.closing,
  };
}

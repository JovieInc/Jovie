import { buildCumulativeGrowth } from '@/lib/audience/overview';
import type { AudienceAction, AudienceMember } from '@/types';
import type { AudienceOverviewProps } from './AudienceOverview';

/** Fixed clock for stories and tests: 23 Dec 2026, 18:00 UTC. */
export const AUDIENCE_OVERVIEW_NOW_MS = Date.UTC(2026, 11, 23, 18, 0, 0);

const MINUTE = 60_000;
const DAY = 86_400_000;

/** Made-up people. None of these are real fans. */
const PEOPLE: readonly [string, string, AudienceAction, number][] = [
  [
    'Maja Ehrling',
    'Gothenburg',
    {
      label: 'Saved Slow Weather',
      eventType: 'date_saved',
      objectLabel: 'Slow Weather',
    },
    2,
  ],
  [
    'Tomas Reyl',
    'Prague',
    {
      label: 'Checked Out Night Ferry',
      eventType: 'content_checked_out',
      objectLabel: 'Night Ferry',
      platform: 'spotify',
    },
    18,
  ],
  [
    'Anouk Dessel',
    'Lyon',
    { label: 'Subscribed', eventType: 'subscription_created' },
    60,
  ],
  [
    'Kofi Amarteh',
    'London',
    {
      label: 'Checked Out A Tour Date',
      eventType: 'tour_date_checked_out',
      objectLabel: 'London, 14 Feb',
    },
    180,
  ],
  [
    'Lena Brandvik',
    'Oslo',
    { label: 'Visited Profile', eventType: 'profile_visited' },
    300,
  ],
  [
    'Jonah Pell',
    'Chicago',
    {
      label: 'Opened Instagram',
      eventType: 'social_opened',
      platform: 'instagram',
    },
    1_500,
  ],
  [
    'Inês Falcoeiro',
    'Porto',
    { label: 'Subscribed', eventType: 'subscription_created' },
    1_700,
  ],
  [
    'Ruben Haas',
    'Berlin',
    {
      label: 'Clicked Listen',
      eventType: 'link_clicked',
      objectLabel: 'Listen',
    },
    3_000,
  ],
  [
    'Mika Oyelaran',
    'Toronto',
    { label: 'Sent A Tip', eventType: 'tip_sent' },
    4_200,
  ],
  [
    'Saoirse Quill',
    'Dublin',
    {
      label: 'Checked Out Glass Coast',
      eventType: 'content_checked_out',
      objectLabel: 'Glass Coast',
      platform: 'apple_music',
    },
    5_000,
  ],
  [
    'Teodor Brask',
    'Copenhagen',
    { label: 'Visited Profile', eventType: 'profile_visited' },
    6_500,
  ],
  [
    'Yara Mendel',
    'Tel Aviv',
    {
      label: 'Saved A Show',
      eventType: 'date_saved',
      objectLabel: 'Copenhagen, 3 Mar',
    },
    8_000,
  ],
  [
    'Hugo Vantaal',
    'Rotterdam',
    { label: 'Subscribed', eventType: 'subscription_created' },
    9_800,
  ],
  [
    'Priya Lanthorn',
    'Melbourne',
    { label: 'Opened The Tip Link', eventType: 'tip_link_opened' },
    11_000,
  ],
  [
    'Emil Strand',
    'Stockholm',
    {
      label: 'Checked Out Orbit',
      eventType: 'content_checked_out',
      objectLabel: 'Orbit',
    },
    13_000,
  ],
  [
    'Noor Habib',
    'Amman',
    { label: 'Visited Profile', eventType: 'profile_visited' },
    15_000,
  ],
  [
    'Céline Arbre',
    'Montréal',
    { label: 'Opened TikTok', eventType: 'social_opened', platform: 'tiktok' },
    17_500,
  ],
  [
    'Daichi Morrow',
    'Osaka',
    {
      label: 'Clicked Tickets',
      eventType: 'link_clicked',
      objectLabel: 'Tickets',
    },
    20_000,
  ],
  [
    'Ilse Varga',
    'Budapest',
    { label: 'Subscribed', eventType: 'subscription_created' },
    24_000,
  ],
  [
    'Felix Ormond',
    'Bristol',
    {
      label: 'Checked Out Harbour Lights',
      eventType: 'content_checked_out',
      objectLabel: 'Harbour Lights',
      platform: 'youtube',
    },
    30_000,
  ],
];

export function makeAudiencePerson(index: number): AudienceMember {
  const entry = PEOPLE[index % PEOPLE.length];
  if (!entry) throw new Error('No made-up person');
  const [displayName, geoCity, action, minutesAgo] = entry;
  return {
    id: `person-${index}`,
    type: index % 4 === 3 ? 'sms' : 'email',
    displayName,
    locationLabel: geoCity,
    geoCity,
    geoCountry: null,
    visits: 3,
    engagementScore: 40,
    intentLevel: 'medium',
    latestActions: [action],
    referrerHistory: [],
    utmParams: {},
    email: null,
    phone: null,
    emailVisibleToArtist: false,
    spotifyConnected: false,
    purchaseCount: 0,
    tipAmountTotalCents: 0,
    tipCount: 0,
    tags: [],
    deviceType: 'mobile',
    lastSeenAt: new Date(
      AUDIENCE_OVERVIEW_NOW_MS - minutesAgo * MINUTE
    ).toISOString(),
  };
}

/** Deterministic daily joins: a slow climb that picks up near a release. */
function dailyJoins(recent: number) {
  const weights = Array.from(
    { length: 90 },
    (_, i) => 1 + i / 30 + (i > 70 ? 2 : 0) + ((i * 7) % 5) / 4
  );
  const sum = weights.reduce((a, b) => a + b, 0);
  const days: { day: string; count: number }[] = [];
  let target = 0;
  let placed = 0;
  weights.forEach((weight, i) => {
    target += (weight / sum) * recent;
    const count = Math.round(target) - placed;
    placed += count;
    if (count > 0) {
      days.push({
        day: new Date(AUDIENCE_OVERVIEW_NOW_MS - (89 - i) * DAY)
          .toISOString()
          .slice(0, 10),
        count,
      });
    }
  });
  return days;
}

export function makeAudienceOverview(
  peopleCount: number,
  anonymousCount: number,
  recentPeopleCount = Math.round(peopleCount * 0.07)
): AudienceOverviewProps & { people: AudienceMember[] } {
  const people = Array.from({ length: Math.min(peopleCount, 20) }, (_, index) =>
    makeAudiencePerson(index)
  );
  return {
    peopleCount,
    baseline: peopleCount - recentPeopleCount,
    counts: {
      identified: peopleCount,
      contacts: Math.min(38, peopleCount),
      anonymous: anonymousCount,
      all: peopleCount + anonymousCount,
    },
    growth: buildCumulativeGrowth(
      dailyJoins(recentPeopleCount),
      peopleCount,
      AUDIENCE_OVERVIEW_NOW_MS
    ),
    people,
    nowMs: AUDIENCE_OVERVIEW_NOW_MS,
  };
}

export function audienceDemoProps() {
  const overview = makeAudienceOverview(1204, 312, 86);
  return {
    mode: 'members' as const,
    view: 'identified' as const,
    sort: 'lastSeen',
    direction: 'desc' as const,
    initialRows: overview.people,
    overview,
    page: 1,
    pageSize: overview.people.length,
    total: overview.peopleCount,
    subscriberCount: overview.counts.identified,
    totalAudienceCount: overview.counts.all,
    filters: { segments: [] },
  };
}

import type { ChatRailContextTarget } from '@/app/app/(shell)/chat/ChatEntityPanelContext';
import type { ChatProfileContextSummary } from '@/app/app/(shell)/chat/ChatEntityRightPanelHost';
import type { ReleaseViewModel } from '@/lib/discography/types';
import type { TaskView } from '@/lib/tasks/types';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { TourDateAnalyticsData } from '@/types/analytics';
import type { DashboardContact } from '@/types/contacts';

export const railCases = ['full', 'new', 'long'] as const;
type RailCase = (typeof railCases)[number];

const created = '2032-04-01T10:00:00.000Z';
const date = '2032-05-12T19:30:00.000Z';
const suffix =
  ' beneath the mirrored tide at the far end of the Lantern Archipelago '
    .repeat(3)
    .trim();

export function makeRailFixtures(variant: RailCase) {
  const sparse = variant === 'new';
  const name = (base: string) =>
    variant === 'long' ? `${base} ${suffix}` : base;
  const profileId = `fixture-profile-${variant}`;
  const profile: ChatProfileContextSummary = {
    id: profileId,
    displayName: name('Mothlight Semaphore'),
    ...(!sparse && {
      completionPercentage: 86,
      hasMusicLinks: true,
      hasSocialLinks: true,
    }),
  };
  const release: ReleaseViewModel = {
    id: `fixture-release-${variant}`,
    profileId,
    title: name('The Glass Ferry Sleeps'),
    slug: 'glass-ferry',
    smartLinkPath: '/l/fixture-glass-ferry',
    status: sparse ? 'draft' : 'scheduled',
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    providers: sparse
      ? []
      : [
          {
            key: 'spotify',
            label: 'Spotify',
            url: 'https://music.example.invalid/ferry',
            path: '/ferry',
            source: 'manual',
            updatedAt: created,
            isPrimary: true,
          },
        ],
    ...(!sparse && {
      releaseDate: date,
      artistNames: [name('Mothlight Semaphore')],
      weeklyStreams: 0,
      totalDurationMs: 185000,
    }),
  };
  const task: TaskView = {
    id: `fixture-task-${variant}`,
    taskNumber: 17,
    creatorProfileId: profileId,
    title: name('Review the ferry poster'),
    description: sparse
      ? null
      : 'Check the print proof before the lantern show.',
    status: sparse ? 'todo' : 'in_progress',
    priority: sparse ? 'none' : 'high',
    assigneeKind: sparse ? 'human' : 'jovie',
    assigneeUserId: null,
    agentType: null,
    agentStatus: sparse ? 'idle' : 'awaiting_review',
    agentInput: null,
    agentOutput: sparse
      ? null
      : { summary: 'The poster proof includes the revised venue.' },
    agentError: null,
    releaseId: sparse ? null : release.id,
    releaseTitle: sparse ? null : release.title,
    releaseDate: sparse ? null : new Date(date),
    parentTaskId: null,
    category: null,
    dueAt: sparse ? null : new Date('2032-05-03T17:00:00Z'),
    scheduledFor: null,
    startedAt: sparse ? null : new Date('2032-04-02T11:00:00Z'),
    completedAt: null,
    position: 1,
    sourceTemplateId: null,
    metadata: null,
    createdAt: new Date(created),
    updatedAt: new Date(sparse ? created : '2032-04-03T15:00:00Z'),
  };
  const show: TourDateViewModel = {
    id: `fixture-show-${variant}`,
    profileId,
    externalId: null,
    provider: sparse ? 'manual' : 'bandsintown',
    eventType: 'tour',
    confirmationStatus: 'confirmed',
    reviewedAt: null,
    title: sparse ? null : name('Lanterns at Low Water'),
    startDate: date,
    startTime: sparse ? null : '19:30',
    timezone: sparse ? null : 'Europe/London',
    venueName: 'Petal Quay Hall',
    city: 'Brasswick Cove',
    region: sparse ? null : 'North Lanternshire',
    country: 'GB',
    latitude: null,
    longitude: null,
    ticketUrl: sparse ? null : 'https://tickets.example.invalid/lanterns',
    ticketStatus: 'available',
    lastSyncedAt: sparse ? null : created,
    createdAt: created,
    updatedAt: created,
  };
  const analytics: TourDateAnalyticsData | undefined = sparse
    ? undefined
    : {
        ticketClicks: 12,
        topCities: [
          { city: show.city, count: 9 },
          { city: 'Bellshoal', count: 3 },
        ],
        topReferrers: [
          { referrer: 'Newsletter', count: 10 },
          { referrer: '', count: 2 },
        ],
      };
  const contact: DashboardContact = {
    id: `fixture-contact-${variant}`,
    creatorProfileId: profileId,
    personName: name('Luma Quillfern'),
    role: 'bookings',
    territories: sparse ? [] : ['GB', 'IE'],
    isActive: true,
    sortOrder: 0,
    ...(!sparse && {
      companyName: 'Cloudwheel Bookings',
      email: 'bookings@example.invalid',
      phone: '+12025550142',
    }),
  };
  const artist: ChatRailContextTarget = {
    kind: 'artist',
    id: `fixture-artist-${variant}`,
    label: name('Mothlight Semaphore'),
    source: 'message',
    focusKey: `artist-${variant}`,
  };
  return { task, show, analytics, release, contact, profile, artist };
}

export type ArtistNotificationsSectionId =
  | 'hero'
  | 'trust'
  | 'capture'
  | 'benefits'
  | 'specWall'
  | 'faq'
  | 'finalCta';

export interface ArtistNotificationsSectionOrderEntry {
  readonly id: ArtistNotificationsSectionId;
  readonly label: string;
  readonly testId: string;
}

export const ARTIST_NOTIFICATIONS_SECTION_ORDER: readonly ArtistNotificationsSectionOrderEntry[] =
  [
    {
      id: 'hero',
      label: 'Hero',
      testId: 'artist-notifications-section-hero',
    },
    {
      id: 'trust',
      label: 'Trust Strip',
      testId: 'artist-notifications-section-trust',
    },
    {
      id: 'capture',
      label: 'Audience',
      testId: 'artist-notifications-section-capture',
    },
    {
      id: 'benefits',
      label: 'Profile',
      testId: 'artist-notifications-section-benefits',
    },
    {
      id: 'specWall',
      label: 'Release Page',
      testId: 'artist-notifications-section-spec-wall',
    },
    {
      id: 'faq',
      label: 'FAQ',
      testId: 'artist-notifications-section-faq',
    },
    {
      id: 'finalCta',
      label: 'Final CTA',
      testId: 'artist-notifications-section-final-cta',
    },
  ];

export const ARTIST_NOTIFICATIONS_SECTION_TEST_IDS = Object.fromEntries(
  ARTIST_NOTIFICATIONS_SECTION_ORDER.map(section => [
    section.id,
    section.testId,
  ])
) as Readonly<Record<ArtistNotificationsSectionId, string>>;

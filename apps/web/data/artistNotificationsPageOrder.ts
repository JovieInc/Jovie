export const ARTIST_NOTIFICATIONS_SECTION_TEST_IDS = {
  hero: 'artist-notifications-section-hero',
  email: 'artist-notifications-section-email',
  confirm: 'artist-notifications-section-confirm',
  countdown: 'artist-notifications-section-countdown',
  audience: 'artist-notifications-section-audience',
  close: 'artist-notifications-section-close',
} as const;

export const ARTIST_NOTIFICATIONS_SECTION_ORDER = Object.values(
  ARTIST_NOTIFICATIONS_SECTION_TEST_IDS
);

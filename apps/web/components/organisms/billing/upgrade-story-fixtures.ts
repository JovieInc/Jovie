import {
  DEMO_UPGRADE_PREVIEW,
  type UpgradePreview,
} from '@/lib/billing/upgrade-preview';

/** The demo artist (JOV-17950), as stories and pictures draw the preview. */
export const STORY_PREVIEW: UpgradePreview = DEMO_UPGRADE_PREVIEW;

export const STORY_PREVIEW_NO_PHOTO: UpgradePreview = {
  ...DEMO_UPGRADE_PREVIEW,
  artist: { ...DEMO_UPGRADE_PREVIEW.artist, avatarUrl: null },
};

export const STORY_PREVIEW_LONG_NAME: UpgradePreview = {
  ...DEMO_UPGRADE_PREVIEW,
  artist: {
    ...DEMO_UPGRADE_PREVIEW.artist,
    displayName: 'Ivo Lindqvist and the Midnight Harbour Lights Orchestra',
  },
};

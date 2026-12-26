import { expect, it } from 'vitest';
import { checkChangelogPictures } from '../customer-changelog-editorial.mjs';

const receipt = {
  schema: 'daily-changelog-receipt/v1',
  window: { key: '2026-12-26' },
  stories: ['new', 'old'].map(id => ({
    id,
    entryId: 'customer-update:' + id,
    summary: 'Release pages: See the latest release.',
  })),
};
it('requires a real local image or explicit fallback for each new visible receipt', () => {
  const checkPicture = edit =>
    checkChangelogPictures({
      markdown: `<!-- daily-changelog-receipt/v1 ${JSON.stringify(receipt)} -->`,
      migrations: { entries: [] },
      overlay: { entries: { 'customer-update:new': edit } },
      legacyIds: ['customer-update:old'],
      exists: src => src === '/images/changelog/release.webp',
    });
  const media = {
    kind: 'image',
    src: '/images/changelog/release.webp',
    alt: 'Release page',
  };
  expect(checkPicture(undefined)).toEqual([
    expect.stringContaining('customer-update:new'),
  ]);
  expect(checkPicture({ fallback: 'automatic' })).toHaveLength(1);
  expect(
    checkPicture({
      media: { ...media, src: '/images/changelog/missing.webp' },
    })
  ).toHaveLength(1);
  expect(checkPicture({ hide: true })).toEqual([]);
  expect(checkPicture({ fallback: 'sidebar-announcement' })).toEqual([]);
  expect(checkPicture({ media })).toEqual([]);
});

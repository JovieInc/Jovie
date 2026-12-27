import { expect, it } from 'vitest';
import {
  assertChangelogFonts,
  checkChangelogPictures,
  isChangelogCapture,
} from '../customer-changelog-editorial.mjs';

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

it('rejects missing glyphs and a fallback even alongside the requested webfont', () => {
  const inter = { familyName: 'Inter', isCustomFont: true, glyphCount: 4 };
  const satoshi = { ...inter, familyName: 'Satoshi Variable' };
  expect(() => assertChangelogFonts([inter, satoshi])).not.toThrow();
  expect(() => assertChangelogFonts([])).toThrow();
  expect(() =>
    assertChangelogFonts([inter, { ...inter, familyName: 'Open Sans' }])
  ).toThrow();
  expect(() =>
    assertChangelogFonts([{ ...inter, isCustomFont: false }])
  ).toThrow();
  expect(() => assertChangelogFonts([{ ...inter, glyphCount: 0 }])).toThrow();
});

it('requires the checked capture to match the published bytes', () => {
  const src = '/images/changelog/offer.webp';
  const proof = { [src]: { sha256: 'captured', fonts: ['Inter'] } };
  expect(isChangelogCapture(src, 'captured', proof)).toBe(true);
  expect(isChangelogCapture(src, 'replaced', proof)).toBe(false);
  expect(isChangelogCapture(src, 'captured', {})).toBe(false);
});

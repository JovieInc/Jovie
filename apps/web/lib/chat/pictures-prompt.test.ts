import { describe, expect, it } from 'vitest';
import {
  buildPicturesPromptSection,
  IMAGE_BRIEF_LINE,
} from '@/prompts/system/pictures';
import { resolveRetouchCapability } from './retouch-capability';
import { buildSystemPrompt } from './system-prompt';

const artist = {
  displayName: 'The Artist',
  username: 'theartist',
  bio: 'Independent alt-pop artist',
  genres: ['alt-pop'],
  spotifyFollowers: 12345,
  spotifyPopularity: 57,
  profileViews: 876,
  hasSocialLinks: true,
  hasMusicLinks: true,
  tippingStats: {
    tipClicks: 10,
    tipsSubmitted: 2,
    totalReceivedCents: 1200,
    monthReceivedCents: 500,
  },
};

const off = buildPicturesPromptSection({
  coverArt: false,
  merchAndPhotoEdits: false,
});

describe('pictures Jovie cannot make', () => {
  it('gives one line and a finished brief for each kind', () => {
    expect(IMAGE_BRIEF_LINE).toBe(
      "I can't make or edit images, so here's a brief you can hand to whoever does."
    );
    expect(off.split(IMAGE_BRIEF_LINE)).toHaveLength(2);
    expect(off).toContain('cover art, photo edits, new merch designs');
    for (const brief of ['Cover art brief', 'Photo edit brief', 'Merch brief'])
      expect(off).toContain(brief);
  });

  it('never sends the model to a tool that cannot draw', () => {
    expect(off).not.toMatch(/createMerch|previewMerchOptions|retouchImage/);
    expect(off).toContain('publishMerchCard');
  });

  it('gives no hint about when, in any place an artist can read it', () => {
    const wait = /\byet\b|temporarily|right now|coming soon/i;
    expect(off).not.toMatch(wait);
    expect(
      resolveRetouchCapability({ entitlements: null, provisioned: false })
        .reason
    ).not.toMatch(wait);
  });

  it('drops cover art from the line once covers are switched on', () => {
    const covers = buildPicturesPromptSection({
      coverArt: true,
      merchAndPhotoEdits: false,
    });
    expect(covers).toContain(
      "Jovie doesn't make: photo edits, new merch designs."
    );
    expect(covers).not.toContain('Cover art brief');
    expect(
      buildPicturesPromptSection({ coverArt: true, merchAndPhotoEdits: true })
    ).not.toContain(IMAGE_BRIEF_LINE);
  });

  it('reaches the chat prompt', () => {
    expect(buildSystemPrompt(artist, [])).toContain(IMAGE_BRIEF_LINE);
  });
});

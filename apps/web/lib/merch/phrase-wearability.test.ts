import { describe, expect, it } from 'vitest';
import {
  assessMerchPhrase,
  MERCH_PHRASE_HERO_MIN_SCORE,
  recommendMerchSource,
} from './phrase-wearability';

const artist = { artistName: 'Tim White' };

describe('assessMerchPhrase', () => {
  // Tim's golden examples (Nov 28 2026): Save the Night is the going-out
  // shirt, Take Me Over is flirty and still works, Never Say a Word needs
  // context a stranger does not have ("never say a word about what?").
  it('ranks the golden examples the way Tim does', () => {
    const save = assessMerchPhrase('Save the Night', artist);
    const take = assessMerchPhrase('Take Me Over', artist);
    const never = assessMerchPhrase('Never Say a Word', artist);

    expect(save.tier).toBe('hero');
    expect(take.tier).toBe('hero');
    expect(never.tier).toBe('skip');
    expect(save.score).toBeGreaterThan(take.score);
    expect(take.score).toBeGreaterThan(never.score);
  });

  it.each(["Love Don't Let Me Down", 'Supernova Girl', "Don't Let Go"])(
    'treats %s as a shirt on its own',
    phrase => {
      const assessment = assessMerchPhrase(phrase, artist);
      expect(assessment.tier).toBe('hero');
      expect(assessment.score).toBeGreaterThanOrEqual(
        MERCH_PHRASE_HERO_MIN_SCORE
      );
    }
  );

  it('keeps a scene title as a supporting print, not the whole shirt', () => {
    expect(assessMerchPhrase('The Deep End', artist).tier).toBe('support');
  });

  it.each([
    'Doge (To Mars)',
    'Take Me Over (Club Remix)',
    'Wheels Up - Extended Mix',
    'Save the Night feat. Someone',
    'Take Me Over Live at the TLA',
    'Take Me Over Acoustic',
    'A Title That Simply Runs Far Too Long For Any Shirt',
    '2026',
    'Tim White',
    '',
  ])('never prints release metadata or filler: %s', phrase => {
    expect(assessMerchPhrase(phrase, artist).tier).toBe('skip');
  });

  it('explains every verdict', () => {
    expect(assessMerchPhrase('Never Say a Word', artist).reasons).not.toEqual(
      []
    );
  });
});

describe('recommendMerchSource', () => {
  it('never recommends a phrase nobody would wear', () => {
    expect(
      recommendMerchSource([
        { sourceText: 'Never Say a Word', wearability: 'skip' as const },
      ])
    ).toBeNull();
  });

  it('recommends the first wearable candidate', () => {
    expect(
      recommendMerchSource([
        { sourceText: 'Doge (To Mars)', wearability: 'skip' as const },
        { sourceText: 'The Deep End', wearability: 'support' as const },
        { sourceText: 'Save the Night', wearability: 'hero' as const },
      ])?.sourceText
    ).toBe('The Deep End');
  });
});

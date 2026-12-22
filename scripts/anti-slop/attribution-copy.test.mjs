import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BANNED_ATTRIBUTION,
  findBannedAttribution,
  scanRepo,
} from './attribution-copy.mjs';

describe('attribution copy never says "Made with Jovie"', () => {
  it('finds none in shipped apps and packages', () => {
    assert.deepEqual(scanRepo(), []);
  });

  it('catches the phrase in every casing and spacing (eval cases)', () => {
    const banned = [
      'Made with Jovie',
      'made with jovie',
      'MADE WITH JOVIE',
      'Made  with\tJovie',
      'made-with-jovie',
      '<span>Made with Jovie</span>',
      "label: 'Made with Jovie ♥'",
    ];
    for (const text of banned) {
      assert.equal(findBannedAttribution(text).length, 1, text);
    }
  });

  it('allows the approved credits and unrelated copy (eval cases)', () => {
    const allowed = [
      'Powered by Jovie',
      'Jovie · Claim yours',
      'Claim yours',
      'Profile QR codes are made by Jovie',
      'madeWith',
      'Made with love in LA',
      'Made with Jovienne Studio',
    ];
    for (const text of allowed) {
      assert.deepEqual(findBannedAttribution(text), [], text);
    }
  });

  it('reports line numbers', () => {
    assert.deepEqual(findBannedAttribution('a\nb Made with Jovie'), [
      { line: 2, text: 'Made with Jovie' },
    ]);
  });

  it('keeps the pattern global so every hit on a line is counted', () => {
    assert.ok(BANNED_ATTRIBUTION.flags.includes('g'));
    assert.equal(
      findBannedAttribution('Made with Jovie, made with jovie').length,
      2
    );
  });
});

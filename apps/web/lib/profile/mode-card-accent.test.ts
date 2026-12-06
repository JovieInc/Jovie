import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ARTWORK_ACCENT,
  PROFILE_MODE_CARD_ORDER,
  type ProfileCardAccentInput,
  resolveProfileCardAccents,
  resolveProfileModeCardAccents,
} from './mode-card-accent';

function accentsFor(cards: readonly ProfileCardAccentInput[]) {
  return resolveProfileCardAccents(cards).map(item => item.accent);
}

const ALLOWED_ACCENTS = ['ion', 'ultra', 'pulse'];

describe('resolveProfileCardAccents', () => {
  it('rotates ion, ultra, pulse in visual order', () => {
    expect(accentsFor([{}, {}, {}, {}])).toEqual([
      'ion',
      'ultra',
      'pulse',
      'ion',
    ]);
  });

  it('never gives adjacent cards the same accent, even on long surfaces', () => {
    const accents = accentsFor(Array.from({ length: 12 }, () => ({})));
    for (let index = 1; index < accents.length; index += 1) {
      expect(accents[index]).not.toBe(accents[index - 1]);
    }
  });

  it('lets an image anchor pick its accent and continues the rotation from it', () => {
    expect(
      accentsFor([{ imageAnchor: 'ultra', hasImage: true }, {}, {}])
    ).toEqual(['ultra', 'pulse', 'ion']);
  });

  it('ignores an image anchor that would repeat the previous card', () => {
    expect(accentsFor([{}, { imageAnchor: 'ion', hasImage: true }])).toEqual([
      'ion',
      'ultra',
    ]);
  });

  it('desaturates cards that carry art and keeps chroma on text cards', () => {
    expect(
      resolveProfileCardAccents([
        { hasImage: true },
        {},
        { imageAnchor: 'pulse' },
      ]).map(item => item.strength)
    ).toEqual(['art', 'text', 'art']);
  });

  it('only ever emits brand hues', () => {
    expect(accentsFor(Array.from({ length: 12 }, () => ({})))).toSatisfy(
      (accents: string[]) => accents.every(a => ALLOWED_ACCENTS.includes(a))
    );
  });
});

describe('resolveProfileModeCardAccents', () => {
  it('maps Selected work pulse, Events ion, Get updates ultra, Payments ion', () => {
    const accents = resolveProfileModeCardAccents({
      listenArtworkAccent: DEFAULT_ARTWORK_ACCENT,
    });

    expect(accents.listen).toEqual({ accent: 'pulse', strength: 'art' });
    expect(accents.events).toEqual({ accent: 'ion', strength: 'text' });
    expect(accents['stay-close']).toEqual({
      accent: 'ultra',
      strength: 'text',
    });
    expect(accents.payments).toEqual({ accent: 'ion', strength: 'text' });
  });

  it('keeps the same hues when the Listen card has no artwork', () => {
    const accents = resolveProfileModeCardAccents();
    expect(PROFILE_MODE_CARD_ORDER.map(kind => accents[kind].accent)).toEqual([
      'pulse',
      'ion',
      'ultra',
      'ion',
    ]);
    expect(accents.listen.strength).toBe('text');
  });

  it('never repeats an accent between neighbouring mode cards', () => {
    for (const anchor of ['ion', 'ultra', 'pulse'] as const) {
      const accents = resolveProfileModeCardAccents({
        listenArtworkAccent: anchor,
      });
      const ordered = PROFILE_MODE_CARD_ORDER.map(kind => accents[kind].accent);
      for (let index = 1; index < ordered.length; index += 1) {
        expect(ordered[index]).not.toBe(ordered[index - 1]);
      }
      for (const accent of ordered) {
        expect(ALLOWED_ACCENTS).toContain(accent);
      }
    }
  });
});

describe('profile-mode-card stylesheet', () => {
  it('declares only brand hues for data-accent', () => {
    const css = readFileSync(
      resolve(__dirname, '../../styles/design-system.css'),
      'utf8'
    );
    const declared = [
      ...css.matchAll(/\.profile-mode-card\[data-accent="([^"]+)"\]/g),
    ].map(match => match[1]);
    expect(declared.length).toBeGreaterThan(0);
    for (const accent of declared) {
      expect(ALLOWED_ACCENTS).toContain(accent);
    }
    const block = css.slice(
      css.indexOf(':where(.profile-mode-card) {'),
      css.indexOf('.profile-mode-card[data-accent-strength')
    );
    expect(block).not.toMatch(/orange|amber|gold/);
  });
});

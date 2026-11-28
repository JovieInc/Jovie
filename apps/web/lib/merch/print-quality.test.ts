import { describe, expect, it } from 'vitest';
import {
  FASHION_PRINT_ACCENTS,
  type FashionPrintPlan,
  planFashionPrint,
} from './fashion-print-layout';
import {
  checkFashionPrintPixels,
  checkFashionPrintPlan,
} from './print-quality';

function plan(
  overrides: Partial<Parameters<typeof planFashionPrint>[0]> = {}
): FashionPrintPlan {
  return planFashionPrint({
    layout: 'slogan_stack',
    phrase: 'Save the Night',
    artistName: 'Tim White',
    ...overrides,
  });
}

describe('checkFashionPrintPlan', () => {
  it.each([
    ['slogan_stack', 'Save the Night', 'hero'],
    ['souvenir_script', 'Take Me Over', 'hero'],
    ['editorial_chest', 'The Deep End', 'support'],
    ['graphic_slogan', 'The Deep End', 'support'],
  ] as const)('passes a %s print of %s', (layout, phrase, phraseTier) => {
    const result = checkFashionPrintPlan(plan({ layout, phrase }), {
      phraseTier,
    });
    expect(result).toEqual({ passed: true, failures: [] });
  });

  it('rejects a phrase that cannot stand on its own', () => {
    const result = checkFashionPrintPlan(
      plan({ layout: 'graphic_slogan', phrase: 'Never Say a Word' }),
      { phraseTier: 'skip' }
    );
    expect(result.failures).toContain('phrase: does not stand on its own');
  });

  it('keeps a supporting phrase out of the hero layouts', () => {
    for (const layout of ['slogan_stack', 'souvenir_script'] as const) {
      const result = checkFashionPrintPlan(
        plan({ layout, phrase: 'The Deep End' }),
        { phraseTier: 'support' }
      );
      expect(result.failures).toContain(
        'phrase: too weak to be the whole shirt'
      );
    }
  });

  it('allows the name alone when no phrase is good enough', () => {
    const nameOnly = plan({ phrase: null });
    expect(nameOnly.nameOnly).toBe(true);
    expect(checkFashionPrintPlan(nameOnly, { phraseTier: null }).passed).toBe(
      true
    );
  });

  it('rejects template filler copy', () => {
    const base = plan();
    const withFiller: FashionPrintPlan = {
      ...base,
      texts: base.texts.map(text =>
        text.role === 'credit'
          ? { ...text, lines: ['JOVIE MERCH SERIES'] }
          : text
      ),
    };
    const result = checkFashionPrintPlan(withFiller, { phraseTier: 'hero' });
    expect(result.failures).toContain('copy: filler "jovie"');
    expect(result.failures).toContain('copy: filler "merch series"');
  });

  it('rejects an artist credit that competes with the phrase', () => {
    const base = plan();
    const phraseSize = base.texts.find(
      text => text.role === 'phrase'
    )!.fontSize;
    const loud: FashionPrintPlan = {
      ...base,
      texts: base.texts.map(text =>
        text.role === 'credit' ? { ...text, fontSize: phraseSize } : text
      ),
    };
    expect(
      checkFashionPrintPlan(loud, { phraseTier: 'hero' }).failures
    ).toContain('hierarchy: artist credit competes with the phrase');
  });

  it('keeps accent colours to lines, never fills or type', () => {
    const base = plan({ layout: 'souvenir_script', accent: 'pulse' });
    const fill: FashionPrintPlan = {
      ...base,
      rules: base.rules.map(rule => ({ ...rule, thickness: 400 })),
    };
    expect(
      checkFashionPrintPlan(fill, { phraseTier: 'hero' }).failures
    ).toContain('colour: accent used as a fill, not a line');

    const accentType: FashionPrintPlan = {
      ...base,
      texts: base.texts.map(text => ({
        ...text,
        color: FASHION_PRINT_ACCENTS.pulse,
      })),
    };
    expect(
      checkFashionPrintPlan(accentType, { phraseTier: 'hero' }).failures
    ).toContain('colour: phrase is not neutral ink');
  });

  it('rejects type set too small to print', () => {
    const base = plan();
    const tiny: FashionPrintPlan = {
      ...base,
      texts: base.texts.map(text => ({ ...text, fontSize: 20 })),
    };
    expect(
      checkFashionPrintPlan(tiny, { phraseTier: 'hero' }).failures
    ).toContain('print: phrase below minimum size');
  });
});

describe('checkFashionPrintPixels', () => {
  it('passes a transparent print with ink in the chest area', () => {
    expect(
      checkFashionPrintPixels({
        cornersTransparent: true,
        inkCoverage: 0.12,
        inkOutsideSafeArea: 0,
      }).passed
    ).toBe(true);
  });

  it('flags an opaque background, an empty sheet and stray ink', () => {
    const result = checkFashionPrintPixels({
      cornersTransparent: false,
      inkCoverage: 0,
      inkOutsideSafeArea: 12,
    });
    expect(result.failures).toEqual([
      'print: background is not transparent',
      'print: almost nothing printed',
      'print: ink outside the chest area',
    ]);
  });

  it('flags a heavy ink block nobody wants to wear', () => {
    expect(
      checkFashionPrintPixels({
        cornersTransparent: true,
        inkCoverage: 0.8,
        inkOutsideSafeArea: 0,
      }).failures
    ).toEqual(['print: ink block too heavy to wear']);
  });
});

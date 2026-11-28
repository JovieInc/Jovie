import { describe, expect, it } from 'vitest';
import {
  balanceLines,
  FASHION_PRINT_SAFE_AREA,
  measureLineEm,
  planFashionPrint,
  textBlockBottom,
} from './fashion-print-layout';

describe('planFashionPrint', () => {
  it('stacks a short slogan one word per line in capitals', () => {
    const plan = planFashionPrint({
      layout: 'slogan_stack',
      phrase: 'Save the Night',
      artistName: 'Tim White',
    });
    const phrase = plan.texts.find(text => text.role === 'phrase')!;
    const credit = plan.texts.find(text => text.role === 'credit')!;

    expect(phrase.lines).toEqual(['SAVE', 'THE', 'NIGHT']);
    expect(phrase.font).toBe('anton');
    expect(credit.lines).toEqual(['TIM WHITE']);
    expect(credit.fontSize).toBeLessThan(phrase.fontSize / 4);
  });

  it('makes the phrase the hero and the artist a small credit in every layout', () => {
    for (const layout of [
      'slogan_stack',
      'souvenir_script',
      'editorial_chest',
      'graphic_slogan',
    ] as const) {
      const plan = planFashionPrint({
        layout,
        phrase: 'Take Me Over',
        artistName: 'Tim White',
        hasGraphic: layout === 'graphic_slogan',
      });
      const phrase = plan.texts.filter(text => text.role === 'phrase');
      const credit = plan.texts.find(text => text.role === 'credit')!;
      expect(phrase).toHaveLength(1);
      expect(credit.fontSize).toBeLessThan(phrase[0]!.fontSize);
    }
  });

  it('keeps every block inside the chest area', () => {
    const safeBottom =
      FASHION_PRINT_SAFE_AREA.top + FASHION_PRINT_SAFE_AREA.height;
    for (const phrase of [
      "Love Don't Let Me Down",
      'Supernova Girl',
      'Sober',
    ]) {
      for (const layout of [
        'slogan_stack',
        'souvenir_script',
        'editorial_chest',
        'graphic_slogan',
      ] as const) {
        const plan = planFashionPrint({
          layout,
          phrase,
          artistName: 'Tim White',
          hasGraphic: true,
        });
        for (const text of plan.texts) {
          expect(text.top).toBeGreaterThanOrEqual(FASHION_PRINT_SAFE_AREA.top);
          expect(textBlockBottom(text)).toBeLessThanOrEqual(safeBottom);
          expect(text.measuredWidth).toBeLessThanOrEqual(
            FASHION_PRINT_SAFE_AREA.width
          );
        }
      }
    }
  });

  it('prints the artist name alone when there is no phrase', () => {
    const plan = planFashionPrint({
      layout: 'slogan_stack',
      phrase: null,
      artistName: 'Tim White',
    });
    expect(plan.nameOnly).toBe(true);
    expect(plan.texts).toHaveLength(1);
    expect(plan.texts[0]!.lines.join(' ')).toBe('TIM WHITE');
  });

  it('sets the editorial look as lowercase italic serif', () => {
    const plan = planFashionPrint({
      layout: 'editorial_chest',
      phrase: 'The Deep End',
      artistName: 'Tim White',
    });
    const phrase = plan.texts.find(text => text.role === 'phrase')!;
    expect(phrase.font).toBe('dmSerifItalic');
    expect(phrase.lines).toEqual(['the deep end']);
  });
});

describe('line balancing', () => {
  it('splits a long phrase into lines of similar width', () => {
    const lines = balanceLines("LOVE DON'T LET ME DOWN", 2, 'anton');
    expect(lines).toHaveLength(2);
    const [first, second] = lines.map(line => measureLineEm(line, 'anton'));
    expect(Math.abs(first! - second!)).toBeLessThan(2);
  });
});

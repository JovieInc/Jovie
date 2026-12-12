import { describe, expect, it } from 'vitest';
import golden from './display.golden.json';
import { CREATOR_ROLES, PERSON_FACT_FIELDS } from './registry';
import { formatPersonFact, parsePersonFact, validatePersonFact } from './units';

describe('person facts registry and units', () => {
  it('covers every field in the golden file', () => {
    expect(Object.keys(golden).sort()).toEqual(
      Object.keys(PERSON_FACT_FIELDS).sort()
    );
  });

  for (const [key, [input, primary, secondary]] of Object.entries(golden)) {
    it(`round trips ${key} through JSON storage and both display preferences`, () => {
      if (input === null) throw new Error('Golden input missing');
      const canonical = parsePersonFact(key, input, { monthDayOnly: true });
      const stored = validatePersonFact(
        key,
        JSON.parse(JSON.stringify(canonical))
      );
      expect(stored).toEqual(canonical);
      expect(formatPersonFact(key, stored, 'imperial')).toEqual({
        primary,
        secondary,
      });
      expect(formatPersonFact(key, stored, 'metric')).toEqual(
        secondary === null
          ? { primary, secondary }
          : { primary: secondary, secondary: primary }
      );
    });
  }

  it('maps each field and assigns default visibility to each applicable role', () => {
    for (const field of Object.values(PERSON_FACT_FIELDS)) {
      expect(Object.values(field.schemaOrg)).toEqual([expect.any(String)]);
      expect(Object.keys(field.defaultVisibility).sort()).toEqual(
        [...field.roles].sort()
      );
    }
    for (const role of CREATOR_ROLES) {
      expect(PERSON_FACT_FIELDS.birth_date.defaultVisibility[role]).toBe(
        'private'
      );
    }
    expect(PERSON_FACT_FIELDS.height.defaultVisibility.model).toBe('public');
    expect(PERSON_FACT_FIELDS.height.defaultVisibility.athlete).toBe('public');
    expect(PERSON_FACT_FIELDS.waist.defaultVisibility.model).toBe('on_request');
    expect(PERSON_FACT_FIELDS.bust_chest.labelOptions).toEqual([
      'Bust',
      'Chest',
    ]);
  });

  it('uses explicit units first and the preference for bare input', () => {
    expect(parsePersonFact('height', '178 cm', { unit: 'imperial' })).toEqual({
      mm: 1780,
    });
    expect(parsePersonFact('height', '178', { unit: 'metric' })).toEqual({
      mm: 1780,
    });
    expect(parsePersonFact('height', '5′10″')).toEqual({ mm: 1778 });
    expect(() => parsePersonFact('weight', '1 lb')).toThrow(RangeError);
    expect(parsePersonFact('weight', '100lbs')).toEqual({ g: 45359 });
    expect(parsePersonFact('shoe_size', '6.5', { sizeSystem: 'UK' })).toEqual({
      value: '6.5',
      system: 'UK',
    });
  });

  it.each([
    ['height', { mm: 499 }],
    ['height', { mm: 2601 }],
    ['height', { mm: 1700.5 }],
    ['weight', { g: 700001 }],
    ['birth_date', { date: '2025-02-29', monthDayOnly: true }],
    ['shoe_size', { value: '8', system: 'AU' }],
    ['dominant_side', { value: 'unknown' }],
    ['languages', { items: [' '] }],
    ['reel_url', { text: 'javascript:alert(1)' }],
    ['__proto__', { text: 'unknown' }],
  ])('rejects invalid canonical values for %s', (key, value) => {
    expect(() => validatePersonFact(key, value)).toThrow();
  });
});

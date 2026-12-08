import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  collect,
  compareToBaseline,
  countsOf,
  findOffenders,
} from './lint-focus-ring-suppression.mjs';

describe('lint-focus-ring-suppression findOffenders', () => {
  it('flags ring-0 on a button without replacement', () => {
    expect(
      findOffenders(`<button className='focus-visible:ring-0 px-2'>Go</button>`)
    ).toHaveLength(1);
  });

  it('allows ring-0 on a button when focus-visible replacement exists', () => {
    expect(
      findOffenders(
        `<button className='focus-visible:ring-0 focus-visible:ring-2'>Go</button>`
      )
    ).toHaveLength(0);
  });

  it('flags descendant trigger suppression arbitrary variants', () => {
    expect(
      findOffenders(
        `<div className="[&_[data-slot=common-dropdown-trigger]]:focus-visible:ring-0" />`
      )
    ).toHaveLength(1);
  });

  it('ignores textarea focus suppression (composite-field owns text entry)', () => {
    expect(
      findOffenders(`<textarea className='focus-visible:ring-0 border-0' />`)
    ).toHaveLength(0);
  });
});

describe('lint-focus-ring-suppression ratchet', () => {
  it('live tree does not exceed the shrink-only baseline', () => {
    const counts = countsOf(collect());
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')).files;
    expect(compareToBaseline(counts, baseline)).toEqual([]);
  });
});

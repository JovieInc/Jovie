import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  borrowsFrame,
  collect,
  compareToBaseline,
  countsOf,
  findOffenders,
  hostDrawnText,
  shrinkNotices,
} from './lint-composite-field.mjs';

describe('findOffenders', () => {
  it('flags an input that drops its own focus outside CompositeField', () => {
    const src = `<div className='rounded-full'><input className='bg-transparent outline-none' /></div>`;
    expect(findOffenders(src)).toHaveLength(1);
  });

  it('flags focus-visible:ring-0 on an Input', () => {
    expect(
      findOffenders(`<Input className='border-0 focus-visible:ring-0' />`)
    ).toHaveLength(1);
  });

  it('allows the same input inside CompositeField', () => {
    const src = `import { CompositeField } from '@jovie/ui/atoms/composite-field';
<CompositeField><input className='bg-transparent outline-none' /></CompositeField>`;
    expect(findOffenders(src)).toHaveLength(0);
  });

  it('allows an input that paints its own ring', () => {
    expect(
      findOffenders(
        `<input className='focus-visible:outline-none focus-visible:ring-2' />`
      )
    ).toHaveLength(0);
  });
});

describe('borrowed frame (icon + bare input)', () => {
  // Regression: the profile Get updates field (Tim, 2026-12-05) put a Mail
  // icon next to a bare transparent input; the input's own focus ring drew a
  // square box around the text only.
  it('flags an icon next to a transparent, unrounded input (deliberate red)', () => {
    const src = `<div className='flex rounded-full border'><Mail /><input className='h-11 flex-1 bg-transparent px-1' /></div>`;
    expect(findOffenders(src)).toHaveLength(1);
  });

  it('flags a borrowed-frame input even when it paints its own ring', () => {
    expect(
      findOffenders(
        `<input className='flex-1 bg-transparent focus-ring-themed focus-visible:ring-2' />`
      )
    ).toHaveLength(1);
  });

  it('allows a standalone input with its own radius or border', () => {
    expect(
      borrowsFrame(`<input className='rounded-md bg-transparent px-2'`)
    ).toBe(false);
    expect(
      borrowsFrame(`<input className='border border-subtle bg-transparent'`)
    ).toBe(false);
  });

  it('ignores non-text controls and visually hidden inputs', () => {
    expect(
      borrowsFrame(`<input type='checkbox' className='bg-transparent'`)
    ).toBe(false);
    expect(borrowsFrame(`<input className='sr-only bg-transparent'`)).toBe(
      false
    );
  });

  it('still flags border-0 as no border of its own', () => {
    expect(
      borrowsFrame(`<input className='border-0 bg-transparent flex-1'`)
    ).toBe(true);
  });

  it('allows the borrowed-frame input inside CompositeField', () => {
    const src = `<CompositeField><Mail /><input className='flex-1 bg-transparent' /></CompositeField>`;
    expect(findOffenders(src)).toHaveLength(0);
  });
});

describe('host-drawn text control outside a frame', () => {
  it('flags an icon next to a HostDrawnInput with no CompositeField (deliberate red)', () => {
    const src = `<div className='flex'><Search /><HostDrawnInput className='flex-1' /></div>`;
    expect(findOffenders(src)).toHaveLength(1);
  });

  it('flags a bare HostDrawnTextarea', () => {
    expect(hostDrawnText(`<HostDrawnTextarea aria-label='Bio'`)).toBe(true);
  });

  it('ignores hidden, file, range and choice host-drawn controls', () => {
    expect(hostDrawnText(`<HostDrawnInput type='file'`)).toBe(false);
    expect(hostDrawnText(`<HostDrawnInput type='range'`)).toBe(false);
    expect(hostDrawnText(`<HostDrawnInput visuallyHidden type='radio'`)).toBe(
      false
    );
    expect(hostDrawnText(`<HostDrawnInput className='hidden'`)).toBe(false);
  });

  it('allows it inside CompositeField or a DS frame that renders one', () => {
    const inField = `<CompositeField><HostDrawnInput /></CompositeField>`;
    const inTool = `<OnboardingToolField><HostDrawnInput /></OnboardingToolField>`;
    expect(findOffenders(inField)).toHaveLength(0);
    expect(findOffenders(inTool)).toHaveLength(0);
  });
});

describe('compareToBaseline', () => {
  it('fails a new offender (deliberate red)', () => {
    expect(compareToBaseline({ 'a.tsx': 1 }, {})).toHaveLength(1);
  });

  it('fails growth past the baseline', () => {
    expect(compareToBaseline({ 'a.tsx': 3 }, { 'a.tsx': 2 })).toHaveLength(1);
  });

  it('passes a shrink with a notice', () => {
    expect(compareToBaseline({}, { 'a.tsx': 1 })).toEqual([]);
    expect(shrinkNotices({}, { 'a.tsx': 1 })).toHaveLength(1);
  });

  it('passes when counts equal the baseline', () => {
    expect(compareToBaseline({ 'a.tsx': 2 }, { 'a.tsx': 2 })).toEqual([]);
  });
});

describe('repository state', () => {
  it('never exceeds the committed baseline', () => {
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')).files;
    expect(compareToBaseline(countsOf(collect()), baseline)).toEqual([]);
  });
});

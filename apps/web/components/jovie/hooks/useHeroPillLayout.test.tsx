import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useHeroPillLayout } from './useHeroPillLayout';
import { SINGLE_LINE_MEASURED_HEIGHT } from './useTextareaAutosize';

type Input = Parameters<typeof useHeroPillLayout>[0];

const ONE_LINE = SINGLE_LINE_MEASURED_HEIGHT;
const TWO_LINES = SINGLE_LINE_MEASURED_HEIGHT + 24;

function input(overrides: Partial<Input> = {}): Input {
  return {
    isHero: true,
    value: '',
    hasChips: false,
    measuredHeight: ONE_LINE,
    isRootPickerOpen: false,
    remeasure: () => {},
    ...overrides,
  };
}

describe('useHeroPillLayout', () => {
  it('keeps the pill from the first character until the draft wraps', () => {
    const { result, rerender } = renderHook(useHeroPillLayout, {
      initialProps: input(),
    });
    expect(result.current).toBe(true);

    rerender(input({ value: 'H' }));
    expect(result.current).toBe(true);

    rerender(input({ value: 'Hey there', measuredHeight: TWO_LINES }));
    expect(result.current).toBe(false);
  });

  it('holds the card when the wider card field fits the draft on one line', () => {
    const { result, rerender } = renderHook(useHeroPillLayout, {
      initialProps: input({ value: 'Hey there', measuredHeight: TWO_LINES }),
    });
    rerender(input({ value: 'Hey there' }));
    expect(result.current).toBe(false);
  });

  it('returns to the pill once the draft is cleared', () => {
    const { result, rerender } = renderHook(useHeroPillLayout, {
      initialProps: input({ value: 'Hey there', measuredHeight: TWO_LINES }),
    });
    rerender(input());
    expect(result.current).toBe(true);
    rerender(input({ value: 'N' }));
    expect(result.current).toBe(true);
  });

  it('remeasures in the same commit whenever pill and card swap', () => {
    const remeasure = vi.fn();
    const { rerender } = renderHook(useHeroPillLayout, {
      initialProps: input({ remeasure }),
    });
    remeasure.mockClear();
    rerender(input({ value: 'H', remeasure }));
    expect(remeasure).not.toHaveBeenCalled();
    rerender(input({ value: 'Hey', measuredHeight: TWO_LINES, remeasure }));
    expect(remeasure).toHaveBeenCalledTimes(1);
  });

  it('keeps a lone slash query in the pill and never pills the thread composer', () => {
    const slash = renderHook(useHeroPillLayout, {
      initialProps: input({
        value: '/rel',
        measuredHeight: TWO_LINES,
        isRootPickerOpen: true,
      }),
    });
    expect(slash.result.current).toBe(true);

    const thread = renderHook(useHeroPillLayout, {
      initialProps: input({ isHero: false }),
    });
    expect(thread.result.current).toBe(false);
  });
});

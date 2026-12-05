import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLIP_HOLD_MS } from './o-flip';
import {
  type NowPlayingFlipInput,
  useNowPlayingFlip,
} from './useNowPlayingFlip';

const ART = 'https://cdn.example.com/art.jpg';
const okDecode = vi.fn(async () => true);

function setup(patch: Partial<NowPlayingFlipInput> = {}, reduced = false) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: reduced, addEventListener: vi.fn() }))
  );
  const handledSeqRef = { current: 0 };
  const props: NowPlayingFlipInput = {
    seq: 0,
    artworkUrl: ART,
    sidebarActive: true,
    handledSeqRef,
    decode: okDecode,
    ...patch,
  };
  const hook = renderHook((p: NowPlayingFlipInput) => useNowPlayingFlip(p), {
    initialProps: props,
  });
  return { ...hook, props, handledSeqRef };
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

describe('useNowPlayingFlip', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    okDecode.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('flips once per user start: art, hold, return, rest', async () => {
    const { result, rerender, props } = setup();
    expect(result.current.phase).toBe('rest');
    rerender({ ...props, seq: 1 });
    await settle();
    expect(result.current.phase).toBe('art');
    expect(result.current.artUrl).toBe(ART);
    expect(result.current.mode).toBe('flip');
    await act(() => vi.advanceTimersByTimeAsync(FLIP_HOLD_MS + 400));
    expect(result.current.phase).toBe('return');
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(result.current.phase).toBe('rest');
    expect(okDecode).toHaveBeenCalledTimes(1);
  });

  it('never flips on auto-advance (the track and art change, the seq does not)', async () => {
    const { result, rerender, props } = setup({ seq: 1 });
    // Mounted mid-session at seq 1: handledSeqRef was seeded by the caller.
    expect(result.current.phase).toBe('rest');
    rerender({ ...props, artworkUrl: 'https://cdn.example.com/next.jpg' });
    rerender({ ...props, artworkUrl: 'https://cdn.example.com/next2.jpg' });
    await settle();
    expect(result.current.phase).toBe('rest');
    expect(okDecode).toHaveBeenCalledTimes(1); // only the first (seq 1) start
  });

  it('does not replay the same start on a re-render', async () => {
    const { result, rerender, props } = setup();
    rerender({ ...props, seq: 1 });
    await settle();
    await act(() => vi.advanceTimersByTimeAsync(FLIP_HOLD_MS + 800));
    expect(result.current.phase).toBe('rest');
    rerender({ ...props, seq: 1 });
    await settle();
    expect(result.current.phase).toBe('rest');
    expect(okDecode).toHaveBeenCalledTimes(1);
  });

  it('flips again for a second user start', async () => {
    const { result, rerender, props } = setup();
    rerender({ ...props, seq: 1 });
    await settle();
    await act(() => vi.advanceTimersByTimeAsync(FLIP_HOLD_MS + 800));
    rerender({ ...props, seq: 2 });
    await settle();
    expect(result.current.phase).toBe('art');
  });

  it('skips the flip when the art fails to decode', async () => {
    const decode = vi.fn(async () => false);
    const { result, rerender, props, handledSeqRef } = setup({ decode });
    rerender({ ...props, decode, seq: 1 });
    await settle();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('rest');
    expect(handledSeqRef.current).toBe(1);
  });

  it('skips the flip when there is no art or the sidebar is not the transport', async () => {
    const none = setup({ artworkUrl: null });
    none.rerender({ ...none.props, seq: 1 });
    await settle();
    expect(none.result.current.phase).toBe('rest');
    const inert = setup({ sidebarActive: false });
    inert.rerender({ ...inert.props, seq: 1 });
    await settle();
    expect(inert.result.current.phase).toBe('rest');
    expect(okDecode).not.toHaveBeenCalled();
  });

  it('cross-fades instead of turning under reduced motion', async () => {
    const { result, rerender, props } = setup({}, true);
    rerender({ ...props, seq: 1 });
    await settle();
    expect(result.current.phase).toBe('art');
    expect(result.current.mode).toBe('fade');
  });

  it('snaps (no flip) when the play came from the keyboard', async () => {
    const { result, rerender, props } = setup();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    rerender({ ...props, seq: 1 });
    await settle();
    expect(result.current.phase).toBe('rest');
    document.dispatchEvent(new Event('pointerdown'));
  });
});

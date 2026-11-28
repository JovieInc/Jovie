import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodeArt,
  FLIP_DECODE_BUDGET_MS,
  type FlipRequest,
  flipMode,
  wantsFlip,
} from './o-flip';

const base: FlipRequest = {
  seq: 1,
  handledSeq: 0,
  artworkUrl: 'https://cdn.example.com/art.jpg',
  sidebarActive: true,
  hidden: false,
  keyboard: false,
};

describe('wantsFlip', () => {
  it.each<[string, Partial<FlipRequest>, boolean]>([
    ['a new user start with art', {}, true],
    ['the same start seen again (once per start)', { handledSeq: 1 }, false],
    [
      'no new start, art changed (auto-advance)',
      { seq: 3, handledSeq: 3 },
      false,
    ],
    ['a track with no art', { artworkUrl: null }, false],
    ['the full player owns the transport', { sidebarActive: false }, false],
    ['a hidden window', { hidden: true }, false],
    ['a keyboard-started play', { keyboard: true }, false],
  ])('%s', (_name, patch, expected) => {
    expect(wantsFlip({ ...base, ...patch })).toBe(expected);
  });

  it('flips again for the next user start', () => {
    expect(wantsFlip({ ...base, seq: 2, handledSeq: 1 })).toBe(true);
  });
});

describe('flipMode', () => {
  it('cross-fades under reduced motion and turns otherwise', () => {
    expect(flipMode(true)).toBe('fade');
    expect(flipMode(false)).toBe('flip');
  });
});

describe('decodeArt', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function stubImage(decode: (() => Promise<void>) | undefined) {
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode = decode;
      }
    );
  }

  it('resolves true when the image decodes', async () => {
    stubImage(() => Promise.resolve());
    await expect(decodeArt('x')).resolves.toBe(true);
  });

  it('resolves false when decoding fails', async () => {
    stubImage(() => Promise.reject(new Error('bad image')));
    await expect(decodeArt('x')).resolves.toBe(false);
  });

  it('resolves false when decode() is unavailable', async () => {
    stubImage(undefined);
    await expect(decodeArt('x')).resolves.toBe(false);
  });

  it('resolves false when decoding outlasts the budget', async () => {
    vi.useFakeTimers();
    stubImage(() => new Promise(() => {}));
    const result = decodeArt('x');
    await vi.advanceTimersByTimeAsync(FLIP_DECODE_BUDGET_MS + 1);
    await expect(result).resolves.toBe(false);
  });
});

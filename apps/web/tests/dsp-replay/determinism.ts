/**
 * Deterministic time, randomness and identifiers (harness spec §7.2).
 *
 * A replay run must be a pure function of the corpus manifest and the seed:
 * two runs with the same inputs produce byte-identical reports. Real clocks,
 * `Math.random`, `crypto.randomUUID` and `crypto.getRandomValues` are all
 * replaced for the duration of a run and restored afterwards.
 *
 * Time is virtual. Nothing sleeps: a simulated provider latency advances the
 * clock instantly, which also keeps provider rate-limit windows honest without
 * spending wall-clock time.
 */

import { createHash } from 'node:crypto';

export interface DeterminismOptions {
  /** Any stable string; the corpus id plus a counter is conventional. */
  readonly seed: string | number;
  /** Virtual epoch in ms. Defaults to 2026-01-01T00:00:00Z. */
  readonly startMs?: number;
}

export interface Determinism {
  readonly seed: string;
  readonly startMs: number;
  now(): number;
  /** Advance the virtual clock and return the new instant. */
  advance(ms: number): number;
  /** Advance to an absolute instant; never moves backwards. */
  advanceTo(instantMs: number): number;
  random(): number;
  nextInt(maxExclusive: number): number;
  uuid(): string;
  randomBytes(length: number): Uint8Array;
  readonly patched: readonly string[];
  restore(): void;
}

/** Default virtual epoch: fixed so reports are comparable across machines. */
export const DEFAULT_START_MS = Date.UTC(2026, 0, 1);

function seedWords(seed: string): [number, number, number, number] {
  const digest = createHash('sha256').update(seed).digest();
  return [
    digest.readUInt32BE(0) ^ 0x9e3779b9,
    digest.readUInt32BE(4) ^ 0x85ebca6b,
    digest.readUInt32BE(8) ^ 0xc2b2ae35,
    digest.readUInt32BE(12) ^ 0x27d4eb2f,
  ];
}

/** sfc32: small, fast, seedable, and identical on every platform. */
function sfc32([a0, b0, c0, d0]: [
  number,
  number,
  number,
  number,
]): () => number {
  let a = a0 | 0;
  let b = b0 | 0;
  let c = c0 | 0;
  let d = d0 | 0;
  return () => {
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const value = (t + d) | 0;
    c = (c + value) | 0;
    return (value >>> 0) / 4_294_967_296;
  };
}

export function installDeterminism(options: DeterminismOptions): Determinism {
  const seed = String(options.seed);
  const startMs = options.startMs ?? DEFAULT_START_MS;
  let current = startMs;
  const random = sfc32(seedWords(seed));
  const patched: string[] = [];
  const restorers: (() => void)[] = [];

  const nextByte = () => Math.floor(random() * 256) & 0xff;

  const randomBytes = (length: number): Uint8Array => {
    const bytes = new Uint8Array(length);
    for (let index = 0; index < length; index++) bytes[index] = nextByte();
    return bytes;
  };

  const uuid = (): string => {
    const bytes = randomBytes(16);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte =>
      byte.toString(16).padStart(2, '0')
    ).join('');
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-');
  };

  // --- Date ---------------------------------------------------------------
  const RealDate = Date;
  const dateProxy = new Proxy(RealDate, {
    construct(target, args, newTarget) {
      return Reflect.construct(
        target,
        args.length === 0 ? [current] : args,
        newTarget
      );
    },
    apply() {
      return new RealDate(current).toString();
    },
    get(target, property, receiver) {
      if (property === 'now') return () => current;
      return Reflect.get(target, property, receiver);
    },
  }) as DateConstructor;
  (globalThis as { Date: DateConstructor }).Date = dateProxy;
  patched.push('Date');
  restorers.push(() => {
    (globalThis as { Date: DateConstructor }).Date = RealDate;
  });

  // --- Math.random --------------------------------------------------------
  const realRandom = Math.random;
  Math.random = random;
  patched.push('Math.random');
  restorers.push(() => {
    Math.random = realRandom;
  });

  // --- performance.now ----------------------------------------------------
  const perf = globalThis.performance as
    | (Performance & { now?: () => number })
    | undefined;
  if (perf && typeof perf.now === 'function') {
    const realNow = perf.now.bind(perf);
    try {
      Object.defineProperty(perf, 'now', {
        configurable: true,
        value: () => current - startMs,
      });
      patched.push('performance.now');
      restorers.push(() => {
        Object.defineProperty(perf, 'now', {
          configurable: true,
          value: realNow,
        });
      });
    } catch {
      // A frozen performance object only costs a determinism check, not a run.
    }
  }

  // --- crypto -------------------------------------------------------------
  const cryptoValue = globalThis.crypto as
    | (Crypto & { randomUUID?: () => string })
    | undefined;
  if (cryptoValue) {
    const realUuid = cryptoValue.randomUUID;
    if (typeof realUuid === 'function') {
      try {
        Object.defineProperty(cryptoValue, 'randomUUID', {
          configurable: true,
          value: uuid,
        });
        patched.push('crypto.randomUUID');
        restorers.push(() => {
          Object.defineProperty(cryptoValue, 'randomUUID', {
            configurable: true,
            value: realUuid,
          });
        });
      } catch {
        // Reported below as an unpatched surface.
      }
    }
    const realGetRandomValues = cryptoValue.getRandomValues?.bind(cryptoValue);
    if (realGetRandomValues) {
      try {
        Object.defineProperty(cryptoValue, 'getRandomValues', {
          configurable: true,
          value: <T extends ArrayBufferView | null>(array: T): T => {
            if (array === null) return array;
            const view = array as unknown as {
              length: number;
              set?: (values: ArrayLike<number>) => void;
              [index: number]: number;
            };
            const filled = randomBytes(Number(view.length));
            if (typeof view.set === 'function') {
              view.set(filled);
            } else {
              for (let index = 0; index < view.length; index++) {
                view[index] = filled[index] ?? 0;
              }
            }
            return array;
          },
        });
        patched.push('crypto.getRandomValues');
        restorers.push(() => {
          Object.defineProperty(cryptoValue, 'getRandomValues', {
            configurable: true,
            value: realGetRandomValues,
          });
        });
      } catch {
        // As above: reported by `patched`.
      }
    }
  }

  return {
    seed,
    startMs,
    now: () => current,
    advance(ms: number) {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new RangeError(`advance(ms): expected a finite >= 0, got ${ms}`);
      }
      current += Math.round(ms);
      return current;
    },
    advanceTo(instantMs: number) {
      if (instantMs > current) current = Math.round(instantMs);
      return current;
    },
    random,
    nextInt(maxExclusive: number) {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new RangeError(`nextInt(max): expected a positive integer`);
      }
      return Math.min(maxExclusive - 1, Math.floor(random() * maxExclusive));
    },
    uuid,
    randomBytes,
    patched,
    restore() {
      for (const restore of restorers.reverse()) restore();
    },
  };
}

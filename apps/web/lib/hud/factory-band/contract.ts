/**
 * Readings behind the factory band on Ovie Ops (JOV-18710).
 *
 * The server sends readings with the time they were taken. Whether a reading
 * is still good is decided here against the viewer's clock, so a screen that
 * stops refreshing goes red instead of staying green.
 */

export const CAPTAIN_READING_MAX_AGE_MS = 90 * 60_000;
export const LINEAR_READING_MAX_AGE_MS = 10 * 60_000;
export const FACTORY_MOVING_WITHIN_MS = 60 * 60_000;
export const FACTORY_SLOW_WITHIN_MS = 3 * 60 * 60_000;
/** Clocks differ a little between hosts; further ahead than this is not a real time. */
export const CLOCK_SKEW_MS = 5 * 60_000;

export const CAPTAIN_STATUSES = [
  'working',
  'waiting',
  'idle',
  'failed',
  'archived',
  'missing',
] as const;
export type CaptainStatus = (typeof CAPTAIN_STATUSES)[number];

export const CAPTAIN_SNAPSHOT_WRITERS = [
  'capy-automation',
  'github-workflow',
] as const;
export type CaptainSnapshotWriter = (typeof CAPTAIN_SNAPSHOT_WRITERS)[number];

export interface FactoryCaptain {
  readonly name: string;
  readonly thread: string;
  readonly status: CaptainStatus;
  readonly model: string | null;
  readonly lastTurnAt: string | null;
  readonly item: string | null;
  readonly blocker: string | null;
}

export type CaptainReading =
  | {
      readonly state: 'read';
      readonly readAt: string;
      readonly writer: CaptainSnapshotWriter;
      readonly captains: readonly FactoryCaptain[];
    }
  | {
      readonly state:
        | 'missing'
        | 'unreadable'
        | 'unavailable'
        | 'not_configured';
      readonly lastReadAt: string | null;
    };

export interface DesignProgress {
  readonly done: number;
  readonly total: number;
}

export interface WaitingOnTim {
  readonly count: number;
  /** True when Linear holds more than one page, so `count` is a floor. */
  readonly more: boolean;
  /** Null on the kiosk link: titles stay on the signed-in screen. */
  readonly titles:
    | readonly { readonly identifier: string; readonly title: string }[]
    | null;
}

export interface FactoryPlan {
  readonly id: string;
  readonly label: string;
  readonly remainingPercent: number | null;
  readonly resetsAt: string | null;
  readonly observedAt: string;
  readonly fresh: boolean;
}

export interface FactoryReadings {
  /** When Linear last answered; null when it never has. */
  readonly linearReadAt: string | null;
  readonly captains: CaptainReading;
  readonly design: DesignProgress | null;
  readonly waiting: WaitingOnTim | null;
  /** Null when the plan registry could not be read. */
  readonly plans: readonly FactoryPlan[] | null;
}

/** Age of a reading, or null when the time is missing, unreadable or in the future. */
export function readingAgeMs(
  iso: string | null | undefined,
  now: number
): number | null {
  const at = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(at) || at - now > CLOCK_SKEW_MS) return null;
  return Math.max(0, now - at);
}

export type CaptainView =
  | {
      readonly fresh: true;
      readonly readAt: string;
      readonly writer: CaptainSnapshotWriter;
      readonly captains: readonly FactoryCaptain[];
    }
  | {
      readonly fresh: false;
      readonly reason: string;
      readonly lastReadAt: string | null;
    };

const NO_READING_REASON = {
  missing: 'The captain watchdog has not posted a reading.',
  unreadable: 'The last captain reading could not be understood.',
  unavailable: 'Linear could not be reached.',
  not_configured: 'Linear is not connected on this server.',
} as const;

export function viewCaptains(
  reading: CaptainReading | undefined,
  now: number
): CaptainView {
  if (!reading) {
    return {
      fresh: false,
      reason: 'Ops could not load the captain reading.',
      lastReadAt: null,
    };
  }
  if (reading.state !== 'read') {
    return {
      fresh: false,
      reason: NO_READING_REASON[reading.state],
      lastReadAt: reading.lastReadAt,
    };
  }
  const age = readingAgeMs(reading.readAt, now);
  if (age === null || age > CAPTAIN_READING_MAX_AGE_MS) {
    return {
      fresh: false,
      reason: 'The last captain reading is more than 90 minutes old.',
      lastReadAt: reading.readAt,
    };
  }
  return {
    fresh: true,
    readAt: reading.readAt,
    writer: reading.writer,
    captains: reading.captains,
  };
}

export type FactoryPulse = {
  readonly state: 'moving' | 'slow' | 'stopped' | 'no-reading';
  readonly lastSignAt: string | null;
};

/**
 * Is the factory moving? Goes by the newest captain turn or merge. Without a
 * fresh captain reading the answer is never "moving", however new the last
 * merge is.
 */
export function factoryPulse(
  captains: CaptainView,
  mergedAt: readonly string[],
  now: number
): FactoryPulse {
  const signs = [
    ...mergedAt,
    ...(captains.fresh
      ? captains.captains.map(captain => captain.lastTurnAt)
      : []),
  ]
    .map(at => ({ at, age: readingAgeMs(at, now) }))
    .filter(
      (sign): sign is { at: string; age: number } =>
        sign.at !== null && sign.age !== null
    )
    .sort((a, b) => a.age - b.age);
  const newest = signs[0];
  const lastSignAt = newest?.at ?? null;
  if (!captains.fresh) return { state: 'no-reading', lastSignAt };
  if (!newest || newest.age > FACTORY_SLOW_WITHIN_MS) {
    return { state: 'stopped', lastSignAt };
  }
  return {
    state: newest.age <= FACTORY_MOVING_WITHIN_MS ? 'moving' : 'slow',
    lastSignAt,
  };
}

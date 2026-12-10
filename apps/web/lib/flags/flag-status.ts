import {
  CODE_FLAG_CONDITIONS,
  type CodeFlagCondition,
} from './code-flag-conditions';
import { CODE_FLAGS, type CodeFlagName, isCodeFlagEnabled } from './code-flags';

/** Shown instead of a fabricated condition when none is recorded. */
export const NO_CONDITION_RECORDED = 'No condition recorded.';

/** Shown when this deployment cannot resolve a flag's stored value. */
export const STATUS_UNKNOWN =
  'Status unknown: this deployment did not resolve the flag.';

export type FlagStatus = 'live' | 'waiting' | 'unknown';

export interface FlagStatusRow {
  readonly flag: CodeFlagName;
  readonly capability: string;
  /** The single line under the bullet: condition, live behaviour or unknown. */
  readonly detail: string;
  readonly status: FlagStatus;
}

export type CodeFlagResolver = (name: CodeFlagName) => boolean;

/**
 * Resolve one flag's status from its stored value. A default is not evidence:
 * only the value this deployment resolves counts, and an unreadable flag is
 * reported as unknown rather than guessed.
 */
export function resolveFlagStatus(
  name: CodeFlagName,
  condition: CodeFlagCondition,
  resolve: CodeFlagResolver = isCodeFlagEnabled
): FlagStatus {
  let enabled: unknown;
  try {
    enabled = resolve(name);
  } catch {
    return 'unknown';
  }
  if (typeof enabled !== 'boolean') return 'unknown';
  const isLive = condition.liveWhen === 'off' ? !enabled : enabled;
  return isLive ? 'live' : 'waiting';
}

/**
 * Every code flag as a status row, in registry (alphabetical) order, so a new
 * flag appears on the home register as soon as it is defined.
 */
export function describeCodeFlagStatuses(
  resolve: CodeFlagResolver = isCodeFlagEnabled
): FlagStatusRow[] {
  return (Object.keys(CODE_FLAGS) as CodeFlagName[]).map(flag => {
    const condition = CODE_FLAG_CONDITIONS[flag];
    const status = resolveFlagStatus(flag, condition, resolve);
    return {
      flag,
      capability: condition.capability,
      detail:
        status === 'live'
          ? condition.live
          : status === 'waiting'
            ? (condition.waitingOn ?? NO_CONDITION_RECORDED)
            : STATUS_UNKNOWN,
      status,
    };
  });
}

const GROUP_ORDER: readonly FlagStatus[] = ['waiting', 'unknown', 'live'];

/** Group rows in register order: waiting first, then unknown, then live. */
export function groupFlagStatusRows(
  rows: readonly FlagStatusRow[]
): Array<{ status: FlagStatus; rows: FlagStatusRow[] }> {
  return GROUP_ORDER.map(status => ({
    status,
    rows: rows.filter(row => row.status === status),
  })).filter(group => group.rows.length > 0);
}

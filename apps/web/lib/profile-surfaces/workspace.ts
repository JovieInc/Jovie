import type {
  ConnectionStatus,
  PresenceSignal,
  ProfilesWorkspaceFilter,
  ProfileWorkspaceRow,
} from '@/components/features/presence/types';
import { isPresenceObservationStale } from './presence-identity';

export type {
  ConnectionStatus,
  ConnectionStatusTone,
  PresenceSignal,
  PresenceSignalKind,
  PresenceSignalTone,
} from '@/components/features/presence/types';

export interface ConnectionsWorkspaceSummary {
  readonly connectionCount: number;
  readonly needsAttentionCount: number;
  readonly bestRank: number | null;
  readonly monitoringLabel: 'Active' | 'Paused' | 'Limited' | 'Unavailable';
}

export type ConnectionPrimaryAction =
  | 'connect'
  | 'reconnect'
  | 'open'
  | 'review'
  | 'upgrade';

const PLATFORM_PRIORITY: Readonly<Record<string, number>> = {
  jovie: 0,
  spotify: 1,
  apple_music: 2,
  youtube_music: 3,
  youtube: 4,
  instagram: 5,
  tiktok: 6,
  soundcloud: 7,
  beatport: 8,
  gmail: 20,
  google_calendar: 21,
};

/** Presence IA outcome tabs (JOV-6170): group by outcome, not raw type. */
const OUTCOME_TAB_KINDS: Readonly<
  Record<
    Exclude<ProfilesWorkspaceFilter, 'all' | 'connector'>,
    readonly string[]
  >
> = {
  identity: ['jovie', 'website'],
  profiles: ['dsp', 'social'],
  catalog: ['authority'],
};

/** Identity work is independent of search availability and monitoring limits. */
export function selectPresenceReviewRows(
  rows: readonly ProfileWorkspaceRow[]
): ProfileWorkspaceRow[] {
  return rows.filter(
    row =>
      !row.id.startsWith('preview:') &&
      row.rowType === 'surface' &&
      (row.qualificationStatus === 'suggested' ||
        row.qualificationStatus === 'conflicting')
  );
}

export function filterProfileWorkspaceRows(
  rows: readonly ProfileWorkspaceRow[],
  filter: ProfilesWorkspaceFilter
): ProfileWorkspaceRow[] {
  if (filter === 'all') return [...rows];
  if (filter === 'connector') {
    return rows.filter(row => row.kind === 'connector');
  }
  // Narrowed to the outcome-tab keys by the guards above.
  const outcomeKinds: readonly string[] = OUTCOME_TAB_KINDS[filter];
  return rows.filter(row => outcomeKinds.includes(row.kind));
}

export function getConnectionStatus(
  row: ProfileWorkspaceRow,
  providerAvailable = true
): ConnectionStatus {
  if (row.rowType === 'surface' && row.visitorBlocker)
    return {
      label: 'Private',
      tone: 'neutral',
      needsAttention: true,
      sortPriority: 0,
      nextAction: row.visitorBlocker.message,
    };
  if (row.rowType === 'connector') {
    if (row.status === 'connected' || row.status === 'syncing') {
      return {
        label: row.status === 'syncing' ? 'Syncing' : 'Active',
        tone: 'success',
        needsAttention: false,
        sortPriority: 2,
        nextAction:
          row.status === 'syncing'
            ? 'Let the current sync finish.'
            : 'No action needed.',
      };
    }
    if (row.status === 'needs_reauth') {
      return {
        label: 'Reconnect Required',
        tone: 'warning',
        needsAttention: true,
        sortPriority: 0,
        nextAction: 'Reconnect this account to resume syncing.',
      };
    }
    if (row.status === 'error') {
      return {
        label: 'Needs Review',
        tone: 'error',
        needsAttention: true,
        sortPriority: 0,
        nextAction: 'Review the connector error and reconnect the account.',
      };
    }
    return {
      label: 'Not Connected',
      tone: 'neutral',
      needsAttention: true,
      sortPriority: 0,
      nextAction: 'Connect this account to enable syncing.',
    };
  }

  if (row.qualificationStatus === 'conflicting') {
    return {
      label: 'Needs Review',
      tone: 'error',
      needsAttention: true,
      sortPriority: 0,
      nextAction: 'Resolve this identity using the retained source evidence.',
    };
  }
  if (row.qualificationStatus === 'suggested') {
    return {
      label: 'Needs Qualification',
      tone: 'warning',
      needsAttention: true,
      sortPriority: 0,
      nextAction:
        'Qualify this identity: confirm the public profile belongs to the artist.',
    };
  }
  if (row.qualificationStatus === 'rejected') {
    return {
      label: 'Not You',
      tone: 'neutral',
      needsAttention: false,
      sortPriority: 4,
      nextAction:
        'This identity was rejected and is retained as negative evidence.',
    };
  }
  // A plan's monitoring quota is not a connection state. A qualified page
  // over the quota is still the artist's own connected profile; the quota
  // is carried by the monitoring and rank cells (lock affordance), the
  // upgrade action and the inspector, never by relabeling the connection
  // "Limit Reached" (JOV-7140 dogfood: six correct profiles read as broken).
  if (row.monitoringState === 'locked') {
    return {
      label: 'Connected',
      tone: 'success',
      needsAttention: false,
      sortPriority: 2,
      nextAction:
        'Upgrade to track search rank for this page; the connection is unaffected.',
    };
  }
  // Preserve source and monitoring actions independently of search health.
  if (row.monitoringState === 'unavailable') {
    return {
      label: 'Unavailable',
      tone: 'neutral',
      needsAttention: true,
      sortPriority: 0,
      nextAction: 'Review the source URL before monitoring this page.',
    };
  }
  if (row.monitoringState === 'paused') {
    return {
      label: 'Paused',
      tone: 'neutral',
      needsAttention: false,
      sortPriority: 4,
      nextAction: 'Review monitoring settings before resuming this page.',
    };
  }
  // JOV-9021: a search-provider outage never masks the artist-owned
  // connection. A qualified surface stays Connected; the outage is carried
  // by the next action and the inspector's monitoring details instead of
  // relabeling the row Unknown.
  if (row.qualificationStatus === 'qualified' && !providerAvailable) {
    return {
      label: 'Connected',
      tone: 'success',
      needsAttention: false,
      sortPriority: 2,
      nextAction:
        'Search checks are not running right now; this connection is unaffected.',
    };
  }
  if (!providerAvailable) {
    return {
      label: 'Not Checked',
      tone: 'neutral',
      needsAttention: false,
      sortPriority: 3,
      nextAction:
        'Search checks are not running right now. You can still inspect the source page.',
    };
  }
  if (isPresenceObservationStale(row.lastObservedAt)) {
    return {
      label: 'Stale',
      tone: 'warning',
      needsAttention: true,
      sortPriority: 1,
      nextAction: 'Review this page; the last check is older than two weeks.',
    };
  }
  if (row.rank === null) {
    return {
      label: row.lastObservedAt ? 'Not Ranked' : 'Not Measured',
      tone: 'neutral',
      needsAttention: false,
      sortPriority: 3,
      nextAction: row.lastObservedAt
        ? 'Missing data is not a failed check. Review the page if it should appear in search.'
        : 'No action needed until the first monitoring run completes.',
    };
  }
  // JOV-9021: a resolved, measured identity is Connected — the artist owns
  // the connection; rank and verification are reported alongside it.
  return {
    label: 'Connected',
    tone: 'success',
    needsAttention: false,
    sortPriority: 2,
    nextAction: 'No action needed.',
  };
}

export function getConnectionPrimaryAction(
  row: ProfileWorkspaceRow
): ConnectionPrimaryAction {
  if (row.rowType === 'connector') {
    if (row.status === 'needs_reauth' || row.status === 'error') {
      return 'reconnect';
    }
    if (row.status === 'not_connected' || row.status === 'disabled') {
      return 'connect';
    }
    return 'open';
  }

  // Identity must be resolved before a monitoring limit can be actionable.
  if (
    row.qualificationStatus === 'conflicting' ||
    row.qualificationStatus === 'suggested'
  ) {
    return 'review';
  }
  if (row.monitoringState === 'locked') return 'upgrade';
  if (
    row.monitoringState === 'unavailable' ||
    row.monitoringState === 'paused'
  ) {
    return 'review';
  }
  return 'open';
}

function statusPriority(row: ProfileWorkspaceRow): number {
  return getConnectionStatus(row).sortPriority;
}

export function sortProfileWorkspaceRows(
  rows: readonly ProfileWorkspaceRow[]
): ProfileWorkspaceRow[] {
  return [...rows].sort((left, right) => {
    // The owned profile is the stable editing entry point, not another
    // external source whose position changes with monitoring health.
    const ownedProfileDifference =
      Number(right.rowType === 'surface' && right.kind === 'jovie') -
      Number(left.rowType === 'surface' && left.kind === 'jovie');
    if (ownedProfileDifference !== 0) return ownedProfileDifference;
    const priorityDifference = statusPriority(left) - statusPriority(right);
    if (priorityDifference !== 0) return priorityDifference;

    const platformDifference =
      (PLATFORM_PRIORITY[left.platform] ?? 10) -
      (PLATFORM_PRIORITY[right.platform] ?? 10);
    if (platformDifference !== 0) return platformDifference;

    const labelDifference = left.label.localeCompare(right.label);
    if (labelDifference !== 0) return labelDifference;
    return left.url.localeCompare(right.url);
  });
}

function monitoringLabelForCounts(input: {
  readonly providerAvailable: boolean;
  readonly activeCount: number;
  readonly pausedCount: number;
  readonly limitedCount: number;
}): ConnectionsWorkspaceSummary['monitoringLabel'] {
  if (!input.providerAvailable) return 'Unavailable';
  if (input.activeCount > 0) return 'Active';
  if (input.pausedCount > 0) return 'Paused';
  if (input.limitedCount > 0) return 'Limited';
  return 'Unavailable';
}

export function summarizeProfileWorkspaceRows(
  rows: readonly ProfileWorkspaceRow[],
  providerAvailable = true
): ConnectionsWorkspaceSummary {
  const surfaceRows = rows.filter(row => row.rowType === 'surface');
  const activeCount = surfaceRows.filter(
    row => row.monitoringState === 'active'
  ).length;
  const pausedCount = surfaceRows.filter(
    row => row.monitoringState === 'paused'
  ).length;
  const limitedCount = surfaceRows.filter(
    row => row.monitoringState === 'locked'
  ).length;
  const measuredRanks = surfaceRows
    .map(row => row.rank)
    .filter((rank): rank is number => rank !== null);

  return {
    connectionCount: rows.length,
    needsAttentionCount: rows.filter(
      row => getConnectionStatus(row).needsAttention
    ).length,
    bestRank: measuredRanks.length > 0 ? Math.min(...measuredRanks) : null,
    monitoringLabel: monitoringLabelForCounts({
      providerAvailable,
      activeCount,
      pausedCount,
      limitedCount,
    }),
  };
}

export function formatProfileRankChange(
  rank: number | null,
  previousRank: number | null
): string {
  if (rank === null || previousRank === null) return '—';
  const change = previousRank - rank;
  if (change === 0) return '—';
  return change > 0 ? `+${change}` : String(change);
}

/**
 * Presence IA signal primitives (JOV-6170).
 *
 * Four separate primitives with distinct rendering contracts — never merged
 * into one unlabeled severity:
 * - `state` — quiet, render as plain status (no attention weight)
 * - `blocker` — something is wrong and blocking this object (loudest)
 * - `finding` — Jovie detected something worth the artist's attention
 * - `recommendation` — Jovie suggests an action (not wrong, just improvable)
 */
/**
 * Classify a workspace row into its four separated signal primitives,
 * derived from the canonical connection status so the two stay in lockstep.
 * Ordered for scan reading: blockers first, quiet state last.
 */
export function getPresenceSignals(
  row: ProfileWorkspaceRow,
  providerAvailable = true
): readonly PresenceSignal[] {
  const status = getConnectionStatus(row, providerAvailable);
  const signals: PresenceSignal[] = [];

  if (status.needsAttention && status.tone === 'error') {
    signals.push({
      kind: 'blocker',
      tone: 'error',
      label: status.label,
      detail: status.nextAction,
      sortOrder: 0,
    });
  } else if (status.needsAttention && status.tone === 'warning') {
    signals.push({
      kind: 'finding',
      tone: 'warning',
      label: status.label,
      detail: status.nextAction,
      sortOrder: 1,
    });
  } else if (status.needsAttention) {
    signals.push({
      kind: 'finding',
      tone: 'neutral',
      label: status.label,
      detail: status.nextAction,
      sortOrder: 1,
    });
  } else if (status.tone === 'success') {
    signals.push({
      kind: 'state',
      tone: 'success',
      label: status.label,
      detail: status.nextAction,
      sortOrder: 3,
    });
  } else {
    signals.push({
      kind: 'state',
      tone: 'neutral',
      label: status.label,
      detail: status.nextAction,
      sortOrder: 3,
    });
  }

  // JOV-7140: the plan quota is a finding about monitoring, kept beside the
  // Connected state instead of replacing it.
  if (
    row.rowType === 'surface' &&
    row.monitoringState === 'locked' &&
    row.qualificationStatus === 'qualified'
  ) {
    signals.push({
      kind: 'finding',
      tone: 'warning',
      label: 'Search Tracking Off',
      detail:
        'Your plan limit covers other pages first. Upgrade to track this one.',
      sortOrder: 1,
    });
  }

  return [...signals].sort((left, right) => left.sortOrder - right.sortOrder);
}

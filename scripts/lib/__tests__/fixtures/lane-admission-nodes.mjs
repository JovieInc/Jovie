/** GraphQL PullRequest nodes for lane admission tests. */
export const HOUR = 3_600_000;
export const NOW = Date.parse('2026-12-19T12:00:00Z');
export const at = hoursAgo => new Date(NOW - hoursAgo * HOUR).toISOString();

export const LANE_FILES = {
  marketing: ['apps/web/components/marketing/Hero.tsx'],
  web: ['apps/web/lib/a.ts'],
  ios: ['apps/ios/App.swift'],
  macos: ['apps/macos/Main.swift'],
  ci: ['.github/workflows/a.yml'],
  fleet: ['scripts/a.mjs'],
  shared: ['pnpm-lock.yaml'],
};

/**
 * @param {number} number
 * @param {{ lane?: keyof typeof LANE_FILES; state?: string; isDraft?: boolean; inQueue?: boolean; mergedAt?: string | null; createdAt?: string; labels?: string[]; commitAt?: string | null; events?: Array<[string, number, string?]> }} [o]
 *   events: [typename shorthand added|removed|ready|draft, hoursAgo, reason]
 */
export function prNode(number, o = {}) {
  const types = {
    added: 'AddedToMergeQueueEvent',
    removed: 'RemovedFromMergeQueueEvent',
    ready: 'ReadyForReviewEvent',
    draft: 'ConvertToDraftEvent',
  };
  return {
    number,
    state: o.state ?? (o.mergedAt ? 'MERGED' : 'OPEN'),
    isDraft: o.isDraft ?? false,
    isInMergeQueue: o.inQueue ?? false,
    createdAt: o.createdAt ?? at(30),
    closedAt: o.mergedAt ?? null,
    mergedAt: o.mergedAt ?? null,
    changedFiles: 1,
    labels: { nodes: (o.labels ?? []).map(name => ({ name })) },
    files: { nodes: LANE_FILES[o.lane ?? 'web'].map(path => ({ path })) },
    commits: {
      nodes:
        o.commitAt === null
          ? []
          : [{ commit: { committedDate: o.commitAt ?? at(29) } }],
    },
    timelineItems: {
      nodes: (o.events ?? []).map(([type, hoursAgo, reason]) => ({
        __typename: types[type],
        createdAt: at(hoursAgo),
        ...(reason ? { reason: reason.toUpperCase() } : {}),
      })),
    },
  };
}

/** A merged PR whose own merge group passed \`hoursAgo\`. */
export const landed = (number, lane, hoursAgo) =>
  prNode(number, {
    lane,
    mergedAt: at(hoursAgo),
    events: [
      ['added', hoursAgo + 0.5],
      ['removed', hoursAgo, 'merged'],
    ],
  });

/** An open PR ejected for its own failure \`hoursAgo\` with no new head since. */
export const failed = (number, lane, hoursAgo, extra = {}) =>
  prNode(number, {
    lane,
    commitAt: at(hoursAgo + 1),
    events: [
      ['added', hoursAgo + 0.5],
      ['removed', hoursAgo, 'failed_checks'],
    ],
    ...extra,
  });

/** One synchronous GraphQL runner serving the lane snapshot from node lists. */
export function snapshotGraphql({
  open = [],
  closed = [],
  blindTimelines = false,
} = {}) {
  const strip = nodes =>
    blindTimelines
      ? nodes.map(n => ({ ...n, timelineItems: { nodes: [] } }))
      : nodes;
  return (query, variables) => {
    const connection = nodes => ({
      pageInfo: { hasNextPage: false, endCursor: null },
      nodes: strip(nodes),
    });
    if (query.includes('search('))
      return { data: { search: connection(closed) } };
    return { data: { repository: { pullRequests: connection(open) } } };
  };
}

type QueryState<T> = {
  readonly data: T | undefined;
  readonly dataUpdatedAt: number;
  readonly dataUpdateCount: number;
};

type PollingQuery<T> = {
  readonly state: QueryState<T>;
};

type PreviousPoll = {
  readonly signature: string;
  readonly dataUpdatedAt: number;
  readonly dataUpdateCount: number;
  unchangedUpdates: number;
};

const previousPolls = new WeakMap<object, PreviousPoll>();

const MAX_UNCHANGED_MULTIPLIER = 4;

export function unchangedPollInterval<T>(
  query: PollingQuery<T>,
  baseIntervalMs: number
): number {
  const { data, dataUpdatedAt, dataUpdateCount } = query.state;
  if (data === undefined) return baseIntervalMs;

  const signature = JSON.stringify(data) ?? '';
  const previous = previousPolls.get(query);
  let unchangedUpdates = 0;

  if (previous) {
    unchangedUpdates = previous.unchangedUpdates;
    if (dataUpdateCount !== previous.dataUpdateCount) {
      unchangedUpdates =
        signature === previous.signature ? unchangedUpdates + 1 : 0;
      previousPolls.set(query, {
        signature,
        dataUpdatedAt,
        dataUpdateCount,
        unchangedUpdates,
      });
    } else if (dataUpdatedAt !== previous.dataUpdatedAt) {
      previousPolls.set(query, {
        signature,
        dataUpdatedAt,
        dataUpdateCount,
        unchangedUpdates,
      });
    }
  } else {
    previousPolls.set(query, {
      signature,
      dataUpdatedAt,
      dataUpdateCount,
      unchangedUpdates,
    });
  }

  return Math.min(
    baseIntervalMs * 2 ** unchangedUpdates,
    baseIntervalMs * MAX_UNCHANGED_MULTIPLIER
  );
}

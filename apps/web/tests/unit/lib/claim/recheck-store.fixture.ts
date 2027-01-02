import { vi } from 'vitest';
export const mocks = (() => {
  const state = { rows: [] as unknown[], updates: [] as unknown[] };
  const limit = vi.fn(async () => state.rows);
  const chain = {
    from: vi.fn(),
    leftJoin: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    limit,
  };
  chain.from.mockReturnValue(chain);
  chain.leftJoin.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  chain.for.mockReturnValue(chain);
  const update = vi.fn(() => ({
    set: vi.fn((values: unknown) => {
      state.updates.push(values);
      return { where: vi.fn().mockResolvedValue(undefined) };
    }),
  }));
  return {
    searchArtists: vi.fn(),
    alertSet: vi.fn().mockResolvedValue('OK'),
    alertDel: vi.fn(),
    state,
    limit,
    select: vi.fn(() => chain),
    update,
    lookupReach: vi.fn(),
    fileCard: vi.fn().mockResolvedValue(undefined),
    assertIdentity: vi.fn().mockResolvedValue(undefined),
    lockIdentity: vi.fn().mockResolvedValue(undefined),
    recordCreated: vi.fn().mockResolvedValue(undefined),
    scheduleReview: vi.fn(),
    enqueueImport: vi.fn().mockResolvedValue('import-job'),
    markImportFailed: vi.fn().mockResolvedValue(undefined),
    enqueueOpenRetryJob: vi.fn().mockResolvedValue('recheck-job'),
    report: vi.fn().mockResolvedValue(undefined),
    slack: vi.fn().mockResolvedValue(undefined),
  };
})();

vi.mock('@/lib/db', () => ({
  db: { select: mocks.select, update: mocks.update },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (op: (tx: unknown) => Promise<unknown>) =>
    op({ select: mocks.select, update: mocks.update }),
}));
vi.mock('@/lib/ingestion/jobs/open-retry-job', () => ({
  enqueueOpenRetryJob: mocks.enqueueOpenRetryJob,
  IngestionRetryLaterError: class extends Error {},
  noOpenRetryJob: vi.fn(() => 'no-open-job'),
  RETRY_SWEEP_BATCH: 25,
  RETRY_SWEEP_WINDOW_MS: 1000,
}));
vi.mock('@/lib/onboarding/spotify-import-retry', () => ({
  enqueueSpotifyImportRetry: mocks.enqueueImport,
  markSpotifyImportFailed: mocks.markImportFailed,
  reportSafely: mocks.report,
  sendSpotifyOutageSlackAlert: mocks.slack,
}));

/**
 * Shared mock harness for the POST /api/account/delete route tests
 * (delete-route.test.ts and delete-route.billing.test.ts). Importing this
 * module registers the route's dependency mocks.
 */
import { vi } from 'vitest';

// ---- hoisted mocks ----
const mockGetCachedAuth = vi.hoisted(() => vi.fn());
const mockWithDbSession = vi.hoisted(() => vi.fn());
const mockWithDbSessionTx = vi.hoisted(() => vi.fn());
const mockCaptureError = vi.hoisted(() => vi.fn());
const mockCheckAccountDeleteRateLimit = vi.hoisted(() => vi.fn());
const mockInvalidateHandleCache = vi.hoisted(() => vi.fn());
const mockInvalidateProfileCache = vi.hoisted(() => vi.fn());
const mockDeleteBlobs = vi.hoisted(() => vi.fn());

const mockDeleteAgentDrafts = vi.hoisted(() => vi.fn());
const mockCancelCustomerSubscriptionsNow = vi.hoisted(() => vi.fn());
const mockCancelSubscriptionNow = vi.hoisted(() => vi.fn());

vi.mock('@/lib/stripe/subscription-cancel', () => ({
  cancelCustomerSubscriptionsNow: mockCancelCustomerSubscriptionsNow,
  cancelSubscriptionNow: mockCancelSubscriptionNow,
}));

vi.mock('@/lib/agent-acquisition/draft-purge.server', () => ({
  deleteAgentDraftsByIds: mockDeleteAgentDrafts,
}));

vi.mock('@vercel/blob', () => ({ del: mockDeleteBlobs }));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mockGetCachedAuth,
}));

vi.mock('@/lib/auth/session', () => ({
  withDbSession: mockWithDbSession,
  withDbSessionTx: mockWithDbSessionTx,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/rate-limit', () => ({
  checkAccountDeleteRateLimit: mockCheckAccountDeleteRateLimit,
  createRateLimitHeaders: vi.fn(() => ({})),
}));

vi.mock('@/lib/onboarding/handle-availability-cache', () => ({
  invalidateHandleCache: mockInvalidateHandleCache,
}));

vi.mock('@/lib/cache/profile', () => ({
  invalidateProfileCache: mockInvalidateProfileCache,
}));

vi.mock('@/lib/http/headers', () => ({
  NO_STORE_HEADERS: {},
}));

vi.mock('@/lib/http/parse-json', () => ({
  parseJsonBody: vi.fn(async (request: Request) => {
    const body = await request.json();
    return { ok: true, data: body };
  }),
}));

// ---- Drizzle chain mock ----
// Each db method returns a chainable proxy that resolves to a configured value.
const selectResults = vi.hoisted(() => ({ queue: [] as unknown[] }));
/** Every tx.delete/db.delete `.where()` arg, recorded with its table. */
const deleteWhereCalls = vi.hoisted(
  () => [] as Array<{ table: unknown; where: unknown }>
);

function makeChain(resolveValue: unknown = undefined) {
  const chain: Record<string, unknown> = {};
  const proxy = new Proxy(chain, {
    get(_, prop) {
      if (prop === 'then') {
        return (resolve: (v: unknown) => void) =>
          Promise.resolve(resolveValue).then(resolve);
      }
      return vi.fn().mockReturnValue(proxy);
    },
  });
  return proxy;
}

const mockDbUpdate = vi.hoisted(() => vi.fn());
const mockDbDelete = vi.hoisted(() => vi.fn());

/** Rows the first feedback delete returns. */
const deletedFeedback = vi.hoisted(() => ({
  rows: [] as Array<{ id: string; source: string }>,
}));
const mockForgetSupportRecords = vi.hoisted(() => vi.fn());
vi.mock('@/lib/customer-voice/forget.server', () => ({
  forgetSupportRecords: mockForgetSupportRecords,
}));

function makeDeleteChain(table: unknown) {
  const chain: Record<string, unknown> = {};
  const proxy = new Proxy(chain, {
    get(_, prop) {
      if (prop === 'then') {
        return (resolve: (v: unknown) => void) =>
          Promise.resolve(
            (table as { source?: unknown } | null)?.source
              ? deletedFeedback.rows
              : undefined
          ).then(resolve);
      }
      if (prop === 'where') {
        return (where: unknown) => {
          deleteWhereCalls.push({ table, where });
          return proxy;
        };
      }
      return vi.fn().mockReturnValue(proxy);
    },
  });
  return proxy;
}

function makeTx() {
  return {
    select: vi.fn().mockImplementation(() => {
      const result =
        selectResults.queue.length > 0 ? selectResults.queue.shift() : [];
      return makeChain(result);
    }),
    update: mockDbUpdate.mockImplementation(() => makeChain()),
    delete: mockDbDelete.mockImplementation((table: unknown) =>
      makeDeleteChain(table)
    ),
  };
}

vi.mock('@/lib/db', () => ({
  db: {
    select: vi.fn().mockImplementation(() => {
      const result =
        selectResults.queue.length > 0 ? selectResults.queue.shift() : [];
      return makeChain(result);
    }),
    delete: mockDbDelete.mockImplementation((table: unknown) =>
      makeDeleteChain(table)
    ),
  },
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: { id: 'users.id', clerkId: 'users.clerkId' },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    userId: 'creatorProfiles.userId',
    usernameNormalized: 'creatorProfiles.usernameNormalized',
    settings: 'creatorProfiles.settings',
  },
}));

vi.mock('@/lib/db/schema/ios-push-devices', () => ({
  iosPushDevices: { userId: 'iosPushDevices.userId' },
}));

vi.mock('@/lib/db/schema/pre-save', () => ({
  preSaveTokens: { userId: 'preSaveTokens.userId' },
}));

vi.mock('@/lib/db/schema/feedback', () => ({
  feedbackItems: {
    id: 'feedbackItems.id',
    userId: 'feedbackItems.userId',
    source: 'feedbackItems.source',
    context: 'feedbackItems.context',
  },
}));

vi.mock('@/lib/db/schema/suppression', () => ({
  emailSuppressions: { createdBy: 'emailSuppressions.createdBy' },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn((...values) => values),
  eq: vi.fn((a, b) => ({ field: a, value: b })),
  inArray: vi.fn((field, values) => ({ field, values })),
  isNotNull: vi.fn(field => ({ isNotNull: field })),
  sql: vi.fn(() => ({})),
}));

// ---- helpers ----
/**
 * The route is imported fresh per test (vi.resetModules), so it holds its own
 * copies of the drizzle tables. Compare by the table's stable drizzle name
 * (`Symbol(drizzle:Name)`) instead of by object identity.
 */
const DRIZZLE_NAME = Symbol.for('drizzle:Name');

function tableName(table: unknown): string | undefined {
  return (table as Record<symbol, string> | null | undefined)?.[DRIZZLE_NAME];
}

/** True when this table was deleted with a `field = value` equality filter. */
function deletedBy(name: string, value: string): boolean {
  return deleteWhereCalls.some(
    call =>
      tableName(call.table) === name &&
      (call.where as { value?: unknown } | null)?.value === value
  );
}

function deletedOn(name: string) {
  return deleteWhereCalls.filter(call => tableName(call.table) === name);
}

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/account/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Reset every mock to the default happy path; call from beforeEach. */
export function resetDeleteRouteMocks() {
  vi.resetModules();
  vi.clearAllMocks();
  selectResults.queue = [];
  deleteWhereCalls.length = 0;
  deletedFeedback.rows = [];

  mockGetCachedAuth.mockResolvedValue({ userId: 'clerk_user_1' });
  mockCheckAccountDeleteRateLimit.mockResolvedValue({ success: true });
  mockDeleteBlobs.mockResolvedValue(undefined);
  mockWithDbSession.mockImplementation(async (operation, options) =>
    operation(options?.clerkUserId ?? 'clerk_user_1')
  );
  mockWithDbSessionTx.mockImplementation(async (operation, options) =>
    operation(makeTx(), options?.clerkUserId ?? 'clerk_user_1')
  );
  mockCancelCustomerSubscriptionsNow.mockResolvedValue(['sub_live']);
  mockCancelSubscriptionNow.mockResolvedValue(undefined);
}

export {
  deletedBy,
  deletedFeedback,
  deletedOn,
  deleteWhereCalls,
  makeRequest,
  makeTx,
  mockCancelCustomerSubscriptionsNow,
  mockCancelSubscriptionNow,
  mockCaptureError,
  mockCheckAccountDeleteRateLimit,
  mockDbDelete,
  mockDbUpdate,
  mockDeleteAgentDrafts,
  mockDeleteBlobs,
  mockForgetSupportRecords,
  mockGetCachedAuth,
  mockInvalidateHandleCache,
  mockInvalidateProfileCache,
  mockWithDbSession,
  mockWithDbSessionTx,
  selectResults,
};

/**
 * app/(shell)/admin/platform-connections/actions.ts
 *
 * Regression coverage for JOV-4228: the admin session userId is the app
 * `users.id` UUID post-cutover, so audit-log user resolution must key on
 * `users.id`, never `users.clerkId`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getCachedAuthMock: vi.fn(),
  privacyGuardMock: vi.fn(),
  checkAdminRoleMock: vi.fn(),
  selectLimitMock: vi.fn(),
  selectWhereMock: vi.fn(),
  dbSelectMock: vi.fn(),
  insertValuesMock: vi.fn(),
  dbInsertMock: vi.fn(),
  eqMock: vi.fn((column: unknown, value: unknown) => ({ column, value })),
  setPlaylistSpotifyClerkUserIdMock: vi.fn(),
  captureErrorMock: vi.fn(),
  revalidatePathMock: vi.fn(),
}));

vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: hoisted.getCachedAuthMock,
}));

vi.mock('@/lib/ovie/privacy-lock/server', () => ({
  assertOviePrivacyUnlocked: hoisted.privacyGuardMock,
}));

vi.mock('@/lib/admin/roles', () => ({
  isAdmin: hoisted.checkAdminRoleMock,
}));

vi.mock('@/lib/db', () => ({
  db: { select: hoisted.dbSelectMock, insert: hoisted.dbInsertMock },
}));

vi.mock('@/lib/db/schema/auth', () => ({
  users: { id: 'users.id', clerkId: 'users.clerk_id' },
}));

vi.mock('@/lib/db/schema/admin', () => ({
  adminAuditLog: { id: 'admin_audit_log.id' },
}));

vi.mock('drizzle-orm', () => ({
  eq: hoisted.eqMock,
}));

vi.mock('@/lib/admin/platform-connections', () => ({
  setPlaylistSpotifyClerkUserId: hoisted.setPlaylistSpotifyClerkUserIdMock,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureErrorMock,
}));

vi.mock('next/cache', () => ({
  revalidatePath: hoisted.revalidatePathMock,
}));

function mockSelectChain(rows: unknown[]) {
  hoisted.selectLimitMock.mockResolvedValue(rows);
  hoisted.selectWhereMock.mockReturnValue({ limit: hoisted.selectLimitMock });
  hoisted.dbSelectMock.mockReturnValue({
    from: vi.fn().mockReturnValue({ where: hoisted.selectWhereMock }),
  });
}

function mockInsertChain() {
  hoisted.insertValuesMock.mockResolvedValue(undefined);
  hoisted.dbInsertMock.mockReturnValue({ values: hoisted.insertValuesMock });
}

describe('admin platform-connections actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Session userId is the app users.id UUID post-cutover (JOV-4228).
    hoisted.getCachedAuthMock.mockResolvedValue({
      userId: 'db-admin-1',
      sessionId: 'session-admin-1',
    });
    hoisted.privacyGuardMock.mockResolvedValue(undefined);
    hoisted.checkAdminRoleMock.mockResolvedValue(true);
    mockSelectChain([{ id: 'db-admin-1' }]);
    mockInsertChain();
  });

  it('updatePlaylistEngineSettings resolves the audit user by users.id', async () => {
    const { setCurrentAdminAsPlaylistSpotifyPublisher } = await import(
      '@/app/app/(shell)/admin/platform-connections/actions'
    );

    const result = await setCurrentAdminAsPlaylistSpotifyPublisher();

    expect(result.success).toBe(true);
    expect(hoisted.getCachedAuthMock).toHaveBeenCalledWith({
      session: 'fresh',
    });
    expect(hoisted.privacyGuardMock).toHaveBeenCalled();
    expect(hoisted.privacyGuardMock.mock.invocationCallOrder[0]).toBeLessThan(
      hoisted.setPlaylistSpotifyClerkUserIdMock.mock.invocationCallOrder[0]
    );
    // The audit-log user lookup must target users.id with the session UUID.
    expect(hoisted.eqMock).toHaveBeenCalledWith('users.id', 'db-admin-1');
    expect(hoisted.eqMock).not.toHaveBeenCalledWith(
      'users.clerk_id',
      expect.anything()
    );
    expect(hoisted.insertValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUserId: 'db-admin-1',
        action: 'playlist_spotify_publisher_updated',
      })
    );
  });

  it('skips the audit row when the session user id resolves to no users row', async () => {
    mockSelectChain([]);

    const { setCurrentAdminAsPlaylistSpotifyPublisher } = await import(
      '@/app/app/(shell)/admin/platform-connections/actions'
    );

    const result = await setCurrentAdminAsPlaylistSpotifyPublisher();

    expect(result.success).toBe(true);
    expect(hoisted.insertValuesMock).not.toHaveBeenCalled();
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      '[Admin Audit] User mapping not found',
      null,
      expect.objectContaining({ userId: 'db-admin-1' })
    );
  });

  it('returns a failure state when the session is unauthenticated', async () => {
    hoisted.getCachedAuthMock.mockResolvedValue({ userId: null });

    const { setCurrentAdminAsPlaylistSpotifyPublisher } = await import(
      '@/app/app/(shell)/admin/platform-connections/actions'
    );

    const result = await setCurrentAdminAsPlaylistSpotifyPublisher();

    expect(result.success).toBe(false);
    expect(hoisted.setPlaylistSpotifyClerkUserIdMock).not.toHaveBeenCalled();
  });

  it('passes the session users.id through setPlaylistSpotifyClerkUserId', async () => {
    hoisted.setPlaylistSpotifyClerkUserIdMock.mockResolvedValue(undefined);

    const { setCurrentAdminAsPlaylistSpotifyPublisher } = await import(
      '@/app/app/(shell)/admin/platform-connections/actions'
    );

    const result = await setCurrentAdminAsPlaylistSpotifyPublisher();

    expect(result.success).toBe(true);
    expect(hoisted.setPlaylistSpotifyClerkUserIdMock).toHaveBeenCalledWith({
      clerkUserId: 'db-admin-1',
      updatedByUserId: 'db-admin-1',
    });
  });
});

// Real actions must stop at the privacy boundary before third-party settings,
// audit reads/writes, or route revalidation.
describe('platform-connections private action failures', () => {
  it.each(['locked', 'privacy storage unavailable'])(
    '%s blocks every action',
    async message => {
      vi.clearAllMocks();
      hoisted.getCachedAuthMock.mockResolvedValue({
        userId: 'db-admin-1',
        sessionId: 'session-admin-1',
      });
      hoisted.checkAdminRoleMock.mockResolvedValue(true);
      hoisted.privacyGuardMock.mockRejectedValue(Error(message));
      const actions = await import(
        '@/app/app/(shell)/admin/platform-connections/actions'
      );
      const results = await Promise.all([
        actions.setCurrentAdminAsPlaylistSpotifyPublisher(),
      ]);
      expect(results).toEqual([{ success: false, message }]);
      expect(hoisted.setPlaylistSpotifyClerkUserIdMock).not.toHaveBeenCalled();
      expect(hoisted.dbSelectMock).not.toHaveBeenCalled();
      expect(hoisted.dbInsertMock).not.toHaveBeenCalled();
      expect(hoisted.revalidatePathMock).not.toHaveBeenCalled();
    }
  );
});

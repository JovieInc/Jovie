import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from './route';

const access = vi.hoisted(() => vi.fn());
const execute = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({ db: { execute } }));
vi.mock('@/lib/creator-documents/access', () => ({
  requireCreatorDocumentAccess: access,
}));
vi.mock('@/lib/auth/session', () => ({
  getSessionContext: async () => ({
    user: { id: 'owner' },
    profile: { id: 'active' },
  }),
  isUnauthorizedSessionError: (error: Error) => error.message === 'denied',
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

const ids = {
  videoId: '11111111-1111-4111-8111-111111111111',
  releaseId: '22222222-2222-4222-8222-222222222222',
};
function attach(input = ids) {
  return PATCH(
    new Request('https://example.com/api/library/relationships', {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
  );
}
describe('video release attachments', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  it('checks the active owner before any write', async () => {
    access.mockRejectedValueOnce(new Error('denied'));
    expect((await attach()).status).toBe(401);
    expect(access).toHaveBeenCalledWith({
      userId: 'owner',
      profileId: 'active',
      ownerOnly: true,
    });
    expect(execute).not.toHaveBeenCalled();
  });
  it('rejects invalid release identifiers', async () => {
    expect((await attach({ ...ids, releaseId: 'bad' })).status).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });
  it('returns 404 for an unmatched pair and 204 for a saved match', async () => {
    execute
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'match' }] });
    expect((await attach()).status).toBe(404);
    expect((await attach()).status).toBe(204);
  });
});

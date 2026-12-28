import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './route';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  list: vi.fn(),
  save: vi.fn(),
  limit: vi.fn(),
}));
vi.mock('@/lib/ovie/privacy-lock/access', () => ({
  getOvieOperatorEntitlements: mocks.auth,
}));
vi.mock('@/lib/leads/scout-store.server', () => ({
  listScoutRows: mocks.list,
  saveScoutReview: mocks.save,
}));
vi.mock('@/lib/rate-limit', () => ({ adminCostRateLimit: mocks.limit }));

const leadId = '7cc3db9d-6315-487d-ab66-c4cdb6c9531c';
const url = `https://staff.example.org/api/admin/leads/scout?id=${leadId}`;
const command = {
  leadId,
  identity: 'a'.repeat(64),
  revision: 1,
  action: { type: 'draft', text: 'A note kept here.' },
};
const post = (body: unknown) =>
  POST(
    new NextRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );

describe('operator scout route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.limit.mockResolvedValue(null);
    mocks.auth.mockResolvedValue({
      isAuthenticated: true,
      isAdmin: true,
      userId: 'operator',
    });
  });
  it('rejects artist and shared manager logins on both methods', async () => {
    mocks.auth.mockResolvedValue({
      isAuthenticated: true,
      isAdmin: false,
      userId: 'artist',
    });
    expect((await GET(new NextRequest(url))).status).toBe(403);
    expect((await post(command)).status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('requires the operator user ID even if another actor field is present', async () => {
    mocks.auth.mockResolvedValue({
      isAuthenticated: true,
      isAdmin: true,
      userId: null,
      actorUserId: 'other',
    });
    expect((await GET(new NextRequest(url))).status).toBe(401);
    expect((await post(command)).status).toBe(401);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('binds fresh access to reads, refuses malformed IDs and never caches', async () => {
    expect((await GET(new NextRequest(`${url}&id=bad`))).status).toBe(400);
    mocks.list.mockResolvedValue([]);
    const result = await GET(new NextRequest(url));
    expect(mocks.auth).toHaveBeenCalledWith({ session: 'fresh' });
    expect(mocks.list).toHaveBeenCalledWith('operator', [leadId]);
    expect(result.headers.get('cache-control')).toContain('no-store');
    expect(await result.json()).toEqual({ rows: [] });
  });
  it('does not accept actor, score, send or lock changes', async () => {
    for (const body of [
      { ...command, actorId: 'other' },
      { ...command, score: 5 },
      { ...command, action: { type: 'send' } },
      { ...command, lastDraft: null },
    ]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('returns the refusal and uses only the authenticated actor for a valid write', async () => {
    mocks.save
      .mockResolvedValueOnce({ error: 'Picked for Playlist.' })
      .mockResolvedValueOnce({ revision: 2 });
    const refused = await post(command);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'Picked for Playlist.' });
    expect((await post(command)).status).toBe(200);
    expect(mocks.save).toHaveBeenCalledWith('operator', command);
  });
});

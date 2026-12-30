import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/mobile/v1/calendar/events/[id]/decision/route';
import {
  confirmEvent,
  rejectEvent,
} from '@/app/app/(shell)/dashboard/tour-dates/events-actions';

const client = await PGlite.create();
const database = drizzle(client);
const mocks = vi.hoisted(() => ({
  track: vi.fn(),
  refresh: vi.fn(),
  update: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  get db() {
    return database;
  },
}));
vi.mock('@/lib/mobile/ready-profile-route', () => ({
  resolveMobileReadyProfile: mocks.resolve,
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'owner' }),
}));
vi.mock('@/app/app/(shell)/dashboard/actions', () => ({
  getDashboardDataEssential: async () => ({
    selectedProfile: { id: 'artist', username: 'GlowEcho' },
  }),
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: mocks.track }));
vi.mock('next/cache', () => ({
  unstable_noStore: vi.fn(),
  revalidateTag: mocks.refresh,
  updateTag: mocks.update,
}));

const id = 'bfb25e63-caf6-4bf3-afe3-bba647ee83b5';
const foreign = 'd3f24c65-0be5-4439-b8bf-c2e363bbad41';
function decide(decision: string, eventId = id) {
  return POST(
    new NextRequest(
      'https://example.test/api/mobile/v1/calendar/events/' +
        eventId +
        '/decision',
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer demo',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ decision }),
      }
    ),
    { params: Promise.resolve({ id: eventId }) }
  );
}
beforeAll(async () => {
  await client.exec(`CREATE TABLE tour_dates (id uuid primary key,profile_id text,confirmation_status text,reviewed_at timestamptz,updated_at timestamptz);
INSERT INTO tour_dates (id,profile_id) VALUES ('${id}','artist'),('${foreign}','other');`);
});
afterAll(() => client.close());
beforeEach(async () => {
  vi.clearAllMocks();
  mocks.resolve.mockResolvedValue({
    ok: true,
    context: {
      clerkUserId: 'owner',
      profile: { id: 'artist', usernameNormalized: 'glowecho' },
    },
  });
  await client.exec(
    "UPDATE tour_dates SET confirmation_status='pending',reviewed_at=null,updated_at=null"
  );
});
it.each(['confirm', 'reject'])(
  'records %s once across concurrent requests and a web replay',
  async decision => {
    const status = decision === 'confirm' ? 'confirmed' : 'rejected';
    const responses = await Promise.all([decide(decision), decide(decision)]);
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');
    }
    const read = async () =>
      (await client.query('SELECT * FROM tour_dates WHERE id=$1', [id])).rows;
    const saved = await read();
    expect(saved[0]).toMatchObject({
      confirmation_status: status,
      reviewed_at: expect.any(Date),
    });
    expect(
      await (decision === 'confirm' ? confirmEvent(id) : rejectEvent(id))
    ).toEqual({ ok: true });
    expect(await read()).toEqual(saved);
    expect(mocks.track).toHaveBeenCalledExactlyOnceWith('event_' + status, {
      profileId: 'artist',
      eventId: id,
    });
    expect(mocks.refresh).toHaveBeenCalledWith('dashboard-data', { expire: 0 });
    expect(mocks.refresh).toHaveBeenCalledWith('profile:glowecho', 'max');
    expect(mocks.refresh).toHaveBeenCalledTimes(2);
    expect(mocks.update).not.toHaveBeenCalled();
  }
);
it('keeps dashboard read-your-own-write invalidation and allows a changed answer', async () => {
  expect(await confirmEvent(id)).toEqual({ ok: true });
  expect(mocks.update).toHaveBeenCalledWith('dashboard-data');
  expect((await decide('reject')).status).toBe(200);
  expect(mocks.track).toHaveBeenCalledTimes(2);
});
it('hides foreign dates even when the answer already matches', async () => {
  expect((await decide('confirm', foreign)).status).toBe(404);
  await client.query(
    "UPDATE tour_dates SET confirmation_status='confirmed' WHERE id=$1",
    [foreign]
  );
  expect((await decide('confirm', foreign)).status).toBe(404);
  expect((await decide('confirm', 'invalid')).status).toBe(404);
  expect((await decide('undo')).status).toBe(400);
  expect(mocks.track).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});
it('requires a mobile bearer session', async () => {
  expect(
    (
      await POST(new NextRequest('https://example.test/'), {
        params: Promise.resolve({ id }),
      })
    ).status
  ).toBe(401);
  expect(mocks.resolve).not.toHaveBeenCalled();
});

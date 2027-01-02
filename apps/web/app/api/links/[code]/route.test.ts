import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ requireAuth: vi.fn(), takeDown: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: mocks.requireAuth }));
vi.mock('@/lib/smart-link-mvp/takedown.server', () => ({
  takeDownInternalSmartLink: mocks.takeDown,
}));

import { DELETE } from './route';

const call = () =>
  DELETE(
    new NextRequest('https://jov.ie/api/links/abcd2345', { method: 'DELETE' }),
    { params: Promise.resolve({ code: 'abcd2345' }) }
  );

describe('DELETE /api/links/[code]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuth.mockResolvedValue({ userId: 'user_team', error: null });
  });

  it('takes down the signed-in maker’s link', async () => {
    mocks.takeDown.mockResolvedValue(true);
    const response = await call();
    expect(response.status).toBe(200);
    expect(mocks.takeDown).toHaveBeenCalledWith({
      code: 'abcd2345',
      userId: 'user_team',
    });
  });

  it('answers 404 alike for a missing link and someone else’s', async () => {
    mocks.takeDown.mockResolvedValue(false);
    expect((await call()).status).toBe(404);
  });

  it('removes nothing for a signed-out visitor', async () => {
    mocks.requireAuth.mockResolvedValue({
      userId: null,
      error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    expect((await call()).status).toBe(401);
    expect(mocks.takeDown).not.toHaveBeenCalled();
  });
});

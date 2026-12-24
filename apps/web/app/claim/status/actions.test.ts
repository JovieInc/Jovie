import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  userId: 'user_1' as string | null,
  limited: false,
  issue: vi.fn(),
  send: vi.fn(),
  capture: vi.fn(),
}));

class Redirect extends Error {
  constructor(readonly to: string) {
    super(to);
  }
}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock('@/lib/auth/cached', () => ({
  getOptionalAuth: async () => ({ userId: h.userId }),
}));
vi.mock('@/lib/claim/artist-proof.server', () => ({
  issueArtistProofCode: h.issue,
  sendArtistProof: h.send,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: h.capture }));
vi.mock('@/lib/rate-limit', () => ({
  claimTokenAccessLimiter: { limit: async () => ({ success: !h.limited }) },
}));

import { getProofCodeAction, sendProofAction } from './actions';

const landsOn = async (action: Promise<unknown>) => {
  try {
    await action;
  } catch (error) {
    if (error instanceof Redirect) return error.to;
    throw error;
  }
  throw new Error('no redirect');
};
const send = ({ code, ...values }: { code: string; place: string }) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return landsOn(sendProofAction(code, form));
};

describe('claim status actions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    h.userId = 'user_1';
    h.limited = false;
    h.issue.mockResolvedValue(true);
    h.send.mockResolvedValue(true);
  });

  it('sends signed-out visitors to sign in and back', async () => {
    h.userId = null;
    expect(await landsOn(getProofCodeAction())).toBe(
      '/signin?redirect_url=%2Fclaim%3Fstate%3Dstatus'
    );
    expect(h.issue).not.toHaveBeenCalled();
  });

  it('gets a code for the signed-in artist', async () => {
    expect(await landsOn(getProofCodeAction())).toBe('/claim?state=status');
    expect(h.issue).toHaveBeenCalledWith('user_1');
  });

  it('sends the code and place the artist named', async () => {
    expect(await send({ code: 'abc', place: 'x_bio' })).toBe(
      '/claim?state=status'
    );
    expect(h.send).toHaveBeenCalledWith('user_1', {
      code: 'abc',
      place: 'x_bio',
    });
  });

  it('asks for a place we accept', async () => {
    expect(await send({ code: 'abc', place: 'myspace' })).toBe(
      '/claim?state=status&e=no_place'
    );
    expect(h.send).not.toHaveBeenCalled();
  });

  it('says when the code no longer works', async () => {
    h.send.mockResolvedValue(false);
    expect(await send({ code: 'old', place: 'x_bio' })).toBe(
      '/claim?state=status&e=old_code'
    );
  });

  it('says nothing was saved when limited or broken', async () => {
    h.limited = true;
    expect(await landsOn(getProofCodeAction())).toBe(
      '/claim?state=status&e=not_saved'
    );
    expect(h.issue).not.toHaveBeenCalled();
    h.limited = false;
    h.issue.mockRejectedValue(new Error('down'));
    expect(await landsOn(getProofCodeAction())).toBe(
      '/claim?state=status&e=not_saved'
    );
    expect(h.capture).toHaveBeenCalled();
  });
});

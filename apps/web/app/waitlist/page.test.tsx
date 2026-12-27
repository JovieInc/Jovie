import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  identity: vi.fn(),
  resolve: vi.fn(),
  access: vi.fn(),
  reservedHandle: vi.fn(),
  gateEnabled: vi.fn(),
  signupClosed: vi.fn(),
  held: vi.fn(),
  accountEntry: vi.fn(),
  needsSetup: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock('@/lib/auth/gate', async () => ({
  ...(await vi.importActual('@/lib/auth/canonical-user-state')),
  resolveRequestAuthIdentity: mocks.identity,
  resolveUserState: mocks.resolve,
  getWaitlistAccess: mocks.access,
  getWaitlistReservedHandle: mocks.reservedHandle,
}));
vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: mocks.gateEnabled,
}));
vi.mock('@/lib/waitlist/held-admission', () => ({
  readReturnOptions: mocks.held,
  readAccountEntryId: mocks.accountEntry,
  accountStillNeedsSetup: mocks.needsSetup,
}));
vi.mock('@/lib/waitlist/public-signup-gate', () => ({
  isPublicSignupClosed: mocks.signupClosed,
}));
vi.mock('@/components/features/waitlist/WaitlistPublicLanding', () => ({
  WaitlistPublicLanding: () => null,
}));
vi.mock('@/components/features/waitlist/WaitlistSuccessView', () => ({
  WaitlistSuccessView: () => null,
}));
vi.mock('@/components/site/MarketingPageContractMarkers', () => ({
  MarketingPageContractMarkers: () => null,
}));

import WaitlistPage from './page';

const noReturn = { recheckAdmission: false, placesOpenAt: null };

describe('waitlist receipt reload', () => {
  beforeEach(() => {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '0');
    mocks.identity.mockResolvedValue({
      clerkUserId: 'ba-user-1',
      email: 'test@example.com',
    });
    mocks.resolve.mockResolvedValue({
      state: 'WAITLIST_PENDING',
      context: { email: 'test@example.com' },
    });
    mocks.gateEnabled.mockResolvedValue(true);
    mocks.signupClosed.mockReturnValue(true);
    mocks.access.mockResolvedValue({ entryId: null, status: null });
    mocks.reservedHandle.mockResolvedValue(null);
    mocks.held.mockResolvedValue(noReturn);
    mocks.needsSetup.mockReset().mockResolvedValue(false);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('hands anonymous visitors to the Pro claim entry when public signup is open', async () => {
    mocks.resolve.mockResolvedValue({ state: 'UNAUTHENTICATED', context: {} });
    mocks.signupClosed.mockReturnValue(false);

    await expect(WaitlistPage()).rejects.toThrow(
      'redirect:/start?plan=pro&interval=month'
    );
    expect(mocks.access).not.toHaveBeenCalled();
  });

  it('keeps the public waitlist form when public signup is closed', async () => {
    mocks.resolve.mockResolvedValue({ state: 'UNAUTHENTICATED', context: {} });

    const result = await WaitlistPage();

    expect(result.props.children.props.children.props.signupClosed).toBe(true);
    expect(mocks.access).not.toHaveBeenCalled();
  });

  it('sends an account that never named an artist back to setup', async () => {
    mocks.resolve.mockResolvedValue({
      state: 'WAITLIST_PENDING',
      dbUserId: 'new-account',
      context: { email: 'artist@example.com' },
    });
    mocks.needsSetup.mockResolvedValue(true);

    await expect(WaitlistPage()).rejects.toThrow('redirect:/start');
    expect(mocks.needsSetup).toHaveBeenCalledWith('new-account');
  });

  it('keeps the receipt when the entry cannot be read, so it never loops with setup', async () => {
    mocks.resolve.mockResolvedValue({
      state: 'WAITLIST_PENDING',
      dbUserId: 'account',
      context: { email: 'artist@example.com' },
    });
    mocks.needsSetup.mockRejectedValue(new Error('db down'));
    mocks.access.mockResolvedValue({
      entryId: 'entry_1',
      status: 'waitlisted',
    });

    const result = await WaitlistPage();

    expect(result.props.children.props.email).toBe('artist@example.com');
  });

  it('renders an honest error when a pending account has no saved receipt', async () => {
    const result = await WaitlistPage();
    const receipt = result.props.children;

    expect(receipt.props.outcome).toBe('receipt_unavailable');
    expect(receipt.props.email).toBe('test@example.com');
  });

  it('shows the saved address but keeps the reason on the server with the public gate off', async () => {
    mocks.gateEnabled.mockResolvedValue(false);
    mocks.resolve.mockResolvedValue({
      state: 'WAITLIST_PENDING',
      dbUserId: 'account',
      context: { email: 'artist@example.com' },
    });
    mocks.accountEntry.mockResolvedValue('entry');
    mocks.reservedHandle.mockResolvedValue('miravale');
    mocks.held.mockResolvedValue({
      ...noReturn,
      hold: 'hold_auto_accept_disabled',
    });
    const result = await WaitlistPage();
    expect(mocks.accountEntry).toHaveBeenCalledWith('account');
    expect(result.props.children.props).toMatchObject({
      reservedHandle: 'miravale',
    });
    expect(result.props.children.props).not.toHaveProperty('hold');
    expect(mocks.access).not.toHaveBeenCalled();
  });

  it('passes the held handle to the pending receipt so copy can claim it', async () => {
    mocks.signupClosed.mockReturnValue(false);
    mocks.access.mockResolvedValue({
      entryId: 'entry_1',
      status: 'waitlisted',
    });
    mocks.reservedHandle.mockResolvedValue('coolartist');

    const result = await WaitlistPage();
    const receipt = result.props.children;

    expect(mocks.reservedHandle).toHaveBeenCalledWith('entry_1');
    expect(receipt.props.reservedHandle).toBe('coolartist');
    expect(receipt.props.email).toBe('test@example.com');
    // Invite-only GTM: the waitlist receipt never carries a paid ask.
    expect(receipt.props.proCheckoutPriceId).toBeUndefined();
  });

  it.each([
    [
      'our own checks held the artist',
      () =>
        mocks.held.mockResolvedValue({ ...noReturn, recheckAdmission: true }),
      true,
    ],
    [
      'the hold has another cause',
      () => mocks.held.mockResolvedValue(noReturn),
      false,
    ],
    [
      'the hold cannot be read',
      () => mocks.held.mockRejectedValue(new Error('db')),
      false,
    ],
  ])(
    'asks for a new decision only when due: %s',
    async (_label, arrange, due) => {
      mocks.access.mockResolvedValue({
        entryId: 'entry_1',
        status: 'waitlisted',
      });
      arrange();

      const result = await WaitlistPage();

      expect(result.props.children.props.recheckAdmission).toBe(due);
      expect(result.props.children.props.email).toBe('test@example.com');
    }
  );

  it('tells the receipt when places open, so an artist held by a full day can come back', async () => {
    mocks.access.mockResolvedValue({
      entryId: 'entry_1',
      status: 'waitlisted',
    });
    mocks.held.mockResolvedValue({
      ...noReturn,
      placesOpenAt: '2026-12-25T00:00:00.000Z',
    });

    const result = await WaitlistPage();
    expect(result.props.children.props.recheckAdmission).toBe(false);
    expect(result.props.children.props.placesOpenAt).toBe(
      '2026-12-25T00:00:00.000Z'
    );
  });

  it('smoke runtime: hands an anonymous visitor to the Pro claim entry with signup open (prod parity)', async () => {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    mocks.resolve.mockResolvedValue({ state: 'UNAUTHENTICATED', context: {} });
    mocks.signupClosed.mockReturnValue(false);

    await expect(WaitlistPage()).rejects.toThrow(
      'redirect:/start?plan=pro&interval=month'
    );
    expect(mocks.access).not.toHaveBeenCalled();
  });

  it('smoke runtime: keeps the landing when public signup is closed', async () => {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    mocks.resolve.mockResolvedValue({ state: 'UNAUTHENTICATED', context: {} });
    mocks.signupClosed.mockReturnValue(true);

    const result = await WaitlistPage();

    expect(result.props.children.props.children.props.signupClosed).toBe(true);
  });

  it('smoke runtime: open signup redirects without auth or a database', async () => {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    mocks.resolve.mockClear();
    mocks.signupClosed.mockReturnValue(false);

    await expect(WaitlistPage()).rejects.toThrow(
      'redirect:/start?plan=pro&interval=month'
    );
    expect(mocks.resolve).not.toHaveBeenCalled();
  });
});

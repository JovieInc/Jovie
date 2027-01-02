import { describe, expect, it, vi } from 'vitest';
import flow, {
  isTestCheckout,
  verifyStagingProfile,
} from '../../golden-path-walk/flow-new-user.mjs';
import { fakeSignupWalkPage } from './fake-signup-walk-page.mjs';

const ORIGIN = 'https://jovie.example';
const ARTIST = 'Canary Artist';

function fixture({
  waitlist = false,
  proofPending = false,
  profileStatus = 200,
  backLeaves = false,
} = {}) {
  const page = fakeSignupWalkPage({
    origin: ORIGIN,
    backLeaves,
    goto: async target => ({
      status: () => (target === ORIGIN ? 200 : profileStatus),
    }),
    onFill: id => {
      if (id === 'otp-autofill-input' && waitlist) {
        page.emit('request', {
          isNavigationRequest: () => true,
          url: () => ORIGIN + '/waitlist',
        });
      }
    },
  });
  const profile = {
    profileId: 'profile-1',
    get handle() {
      return page.pickedHandle();
    },
  };
  Object.assign(page, {
    waitForResponse: async predicate => {
      const response = {
        url: () => ORIGIN + '/api/onboarding/claim',
        request: () => ({ method: () => 'POST' }),
        ok: () => true,
        status: () => 200,
        json: async () => ({ profile, proofPending }),
      };
      expect(predicate(response)).toBe(true);
      return response;
    },
  });
  const snap = vi.fn();
  return {
    ctx: /** @type {Parameters<typeof flow>[0]} */ (
      /** @type {unknown} */ ({
        page,
        snap,
        otp: async () => '123456',
        email: 'browse-ready+synthetic-prodcert-fixture@jov.ie',
        ARTIST,
        ARTIST_SPOTIFY: 'https://open.spotify.com/artist/fixture',
        ORIGIN,
      })
    ),
    page,
    snap,
  };
}

describe('registered new-visitor walk', () => {
  it('follows the current link and records first value at the claimed profile', async () => {
    const { ctx, page, snap } = fixture();
    await flow(ctx);
    expect(page.getByRole).toHaveBeenCalledWith('link', {
      name: 'Claim your profile',
      exact: true,
    });
    expect(page.getByRole).toHaveBeenCalledWith('heading', {
      name: ARTIST,
      level: 1,
      exact: true,
    });
    expect(snap).toHaveBeenLastCalledWith('profile live', {
      receiptReached: true,
      receiptMs: expect.any(Number),
    });
  });

  it('picks email on the save step on every origin, not only staging', async () => {
    const { ctx, page } = fixture();
    await flow(ctx);
    expect(page.getByRole).toHaveBeenCalledWith('heading', {
      name: 'Save your page',
      exact: true,
    });
    expect(page.locator).toHaveBeenCalledWith('[data-auth-email-method]');
    expect(page.getByRole).toHaveBeenCalledWith('button', {
      name: 'Send Code',
      exact: true,
    });
  });

  it('checks the browser Back at the email step against the save step (JOV-18766)', async () => {
    const { ctx, page, snap } = fixture();
    await flow(ctx);
    expect(page.goBack).toHaveBeenCalledTimes(2);
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(snap).toHaveBeenCalledWith('first step back leaves');
    expect(snap).toHaveBeenCalledWith('email step survives a refresh');
    expect(snap).toHaveBeenCalledWith('browser back one step');
  });

  it('fails when the browser Back at the email step leaves sign-up (JOV-18766)', async () => {
    const { ctx, snap } = fixture({ backLeaves: true });
    await expect(flow(ctx)).rejects.toThrow('not the save step');
    expect(snap).not.toHaveBeenCalledWith(
      'browser back one step',
      expect.anything()
    );
  });

  it('fails if a waitlist navigation starts, even if the claim later succeeds', async () => {
    const { ctx, snap } = fixture({ waitlist: true });
    await expect(flow(ctx)).rejects.toThrow('Walk visited /waitlist');
    expect(snap).not.toHaveBeenCalledWith('profile live', expect.anything());
  });

  it('fails when the public URL does not render the claimed profile', async () => {
    const { ctx, snap } = fixture({ profileStatus: 404 });
    await expect(flow(ctx)).rejects.toThrow(
      'Public profile did not return HTTP 200'
    );
    expect(snap).not.toHaveBeenCalledWith('profile live', expect.anything());
  });

  it('fails when the claimed profile still requires operator proof', async () => {
    const { ctx, page } = fixture({ proofPending: true });
    await expect(flow(ctx)).rejects.toThrow('requires operator proof');
    expect(page.goto).toHaveBeenCalledTimes(1);
  });
});

describe('staging checkout boundary', () => {
  it.each(['c', 'g'])('accepts hosted TEST sessions at /%s/pay only', route => {
    const path = '/' + route + '/pay/cs_test_ABC123';
    expect(isTestCheckout(new URL(path, 'https://checkout.stripe.com'))).toBe(
      true
    );
    expect(
      isTestCheckout(
        new URL(path.replace('test_', 'live_'), 'https://checkout.stripe.com')
      )
    ).toBe(false);
    expect(isTestCheckout(new URL(path, 'https://example.com'))).toBe(false);
    expect(isTestCheckout(new URL(path, 'http://checkout.stripe.com'))).toBe(
      false
    );
  });
});

describe('staging profile as a signed-out visitor', () => {
  it.each([
    [{ proofPending: true }, 404, '', true],
    [{ proofPending: true }, 200, ARTIST, false],
    [{ proofPending: true }, 500, '', false],
    [{}, 200, ARTIST, true],
    [{}, 404, '', false],
    [{}, 200, 'Wrong artist', false],
    [{ proofPending: false }, 200, ARTIST, false],
  ])(
    'checks %o against HTTP %i and %s',
    async (claim, status, name, passes) => {
      const label = {
        filter: () => label,
        first: () => label,
        waitFor: async () => {},
        innerText: async () => name,
      };
      const guest = {
        goto: async () => ({ status: () => status }),
        url: () => 'https://staging.jov.ie/artist',
        getByTestId: () => label,
      };
      const check = verifyStagingProfile(guest, 'artist', ARTIST, claim);
      if (passes) await expect(check).resolves.toBeUndefined();
      else await expect(check).rejects.toThrow();
    }
  );
});

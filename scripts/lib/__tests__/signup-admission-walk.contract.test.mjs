import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  blocked,
  customerFailure,
  customerReport,
  customerWidth,
  isLiveCheckout,
  openLiveCheckout,
  steady,
} from '../../golden-path-walk/first-customer.mjs';
import flow, {
  accountSearch,
  classifyClaim,
} from '../../golden-path-walk/flow-signup-admission.mjs';
import {
  listedArtistReport,
  publicReport,
  runSignupAdmission,
  walkRunId,
} from '../../golden-path-walk/run-signup-admission.mjs';

const ORIGIN = 'https://jovie.example';
const HANDLE = 'canaryartist';
const EMAIL = 'browse-ready+synthetic-prodcert-lfixture@jov.ie';
const CODE = '918273';
const TOKEN = 'release-token-fixture';

const admitted = {
  profile: { profileId: 'profile-1', handle: HANDLE },
  proofPending: true,
};
const undecided = { claimed: 0, admissionPending: true };

function fixture({ responses, isPublic = false, waitlistVisit = false }) {
  let url = ORIGIN;
  const page = Object.assign(new EventEmitter(), {
    goto: async target => {
      url = target;
    },
    url: () => url,
    waitForURL: async () => {},
    getByRole: (_role, { name }) => {
      const locator = {
        ...element(),
        and: () => locator,
        click: async () => {
          if (name === 'Claim your profile') url = ORIGIN + '/start';
        },
      };
      return locator;
    },
    getByTestId: id => element(id),
    getByLabel: label => element(label),
    getByText: () => element(),
    locator: () => element(),
  });
  function element(id = '') {
    const locator = {
      first: () => locator,
      last: () => locator,
      filter: () => locator,
      getByTestId: child => element(child),
      getByLabel: label => element(label),
      waitFor: async () => {},
      isVisible: async () => false,
      click: async () => {},
      fill: async () => {
        if (id !== 'otp-autofill-input') return;
        if (waitlistVisit)
          page.emit('request', {
            isNavigationRequest: () => true,
            url: () => ORIGIN + '/waitlist',
          });
        for (const { status = 200, body } of responses)
          page.emit('response', {
            url: () => ORIGIN + '/api/onboarding/claim',
            request: () => ({ method: () => 'POST' }),
            ok: () => status < 400,
            json: async () => body,
          });
      },
    };
    return locator;
  }
  const snap = vi.fn();
  return {
    snap,
    page,
    ctx: /** @type {Parameters<typeof flow>[0]} */ (
      /** @type {unknown} */ ({
        page,
        snap,
        otp: async () => CODE,
        email: EMAIL,
        ARTIST: 'Canary Artist',
        ARTIST_SPOTIFY: 'https://open.spotify.com/artist/fixture',
        ORIGIN,
        sql: async () => [{ is_public: isPublic }],
        decisionMs: 20,
        accountsMs: 0,
      })
    ),
  };
}

beforeEach(() => {
  vi.stubEnv('HANDLE', HANDLE);
});

describe('classifyClaim', () => {
  it.each([
    ['admitted-awaiting-proof', { ok: true, body: admitted }],
    ['waitlisted', { ok: true, body: { waitlist: { status: 'waitlisted' } } }],
    ['undecided', { ok: true, body: undecided }],
    ['failed', { ok: false, body: { error: 'nope' } }],
    ['failed', { ok: true, body: null }],
    [
      'admitted-public',
      { ok: true, body: { ...admitted, proofPending: undefined } },
    ],
    [
      'failed',
      {
        ok: true,
        body: { ...admitted, profile: { profileId: 'p', handle: 'other' } },
      },
    ],
    [null, { ok: true, body: { claimed: 1 } }],
  ])('reads %s', (expected, input) => {
    expect(classifyClaim({ ...input, handle: HANDLE })).toBe(expected);
  });
});

describe('signup admission flow', () => {
  it('passes a private profile that keeps the chosen handle', async () => {
    const { ctx, snap } = fixture({ responses: [{ body: admitted }] });
    await flow(ctx);
    expect(snap.mock.calls.slice(-2)).toEqual([
      ['admission decided', { admission: 'admitted-awaiting-proof' }],
      ['account search', { accounts: 'not started' }],
    ]);
  });

  it('passes a page that is live at once', async () => {
    const { ctx, snap } = fixture({
      responses: [{ body: { profile: admitted.profile } }],
      isPublic: true,
    });
    await flow(ctx);
    expect(snap).toHaveBeenCalledWith('admission decided', {
      admission: 'admitted-public',
    });
  });

  it('waits through an undecided answer for the retry that admits', async () => {
    const { ctx } = fixture({
      responses: [{ body: undecided }, { body: admitted }],
    });
    await expect(flow(ctx)).resolves.toBeUndefined();
  });

  it.each([
    ['waitlisted', { responses: [{ body: { waitlist: {} } }] }],
    ['waitlisted', { responses: [{ body: admitted }], waitlistVisit: true }],
    ['undecided', { responses: [{ body: undecided }] }],
    ['failed', { responses: [{ status: 500, body: {} }] }],
    ['failed', { responses: [] }],
    ['failed', { responses: [{ body: admitted }], isPublic: true }],
    ['failed', { responses: [{ body: { profile: admitted.profile } }] }],
  ])('records %s and fails', async (admission, options) => {
    const { ctx, snap, page } = fixture(options);
    await expect(flow(ctx)).rejects.toThrow();
    expect(snap).toHaveBeenLastCalledWith('admission decided', { admission });
    expect(page.listenerCount('response')).toBe(0);
  });
});

describe('account search', () => {
  const search = (...rows) => {
    const sql = vi.fn(async () => (rows.length > 1 ? [rows.shift()] : rows));
    return accountSearch({ sql, profileId: 'p', limitMs: 40, pauseMs: 1 });
  };
  it('waits for the accounts, or for a finished search without any', async () => {
    const row = (accounts, status) => ({ accounts, status });
    const waiting = row(0, 'pending');
    expect(await search(waiting, row(2, 'pending'))).toBe('found');
    const finished = await search(waiting, row(0, 'succeeded'));
    expect(finished).toBe('nothing listed');
  });
  it('tells a search still waiting from one that never began', async () => {
    expect(await search({ accounts: 0, status: 'pending' })).toBe('waiting');
    expect(await search({ accounts: 0, status: null })).toBe('not started');
  });
  it('never turns a new artist away when it cannot be read', async () => {
    const { ctx, snap } = fixture({ responses: [{ body: admitted }] });
    ctx.sql = vi
      .fn()
      .mockResolvedValueOnce([{ is_public: false }])
      .mockRejectedValue(new Error(TOKEN));
    await expect(flow(ctx)).resolves.toBeUndefined();
    expect(snap).toHaveBeenLastCalledWith('account search', {
      accounts: 'not checked',
    });
  });
});

describe('public output', () => {
  const steps = [
    { title: 'homepage', url: ORIGIN },
    { title: `profile for ${EMAIL} ${CODE}`, url: `${ORIGIN}/${HANDLE}` },
    { title: 'admission decided', admission: 'admitted-awaiting-proof' },
  ];

  function run(overrides = {}) {
    const lines = [];
    const lease = vi.fn(async action =>
      action === 'create'
        ? { email: EMAIL, leaseId: 'lease-1', releaseToken: TOKEN }
        : { ok: true }
    );
    const deps = {
      selectArtist: async () => ({ name: 'Canary Artist', url: 'spotify' }),
      lease,
      walk: vi.fn(async () => ({ steps, exitCode: 0 })),
      print: line => lines.push(line),
      runId: 'signup-1',
      ...overrides,
    };
    return { lines, deps, passed: runSignupAdmission(deps) };
  }

  it('names a width only when a signed-out visitor must open the page', () => {
    const rule = readFileSync(
      new URL(
        '../../../apps/web/lib/profile/ordinary-run-publication.ts',
        import.meta.url
      ),
      'utf8'
    ).match(/l\.run_id ~ '([^']+)'/u)?.[1];
    expect(rule).toBeTruthy();
    const visible = new RegExp(rule, 'u');
    expect(visible.test(walkRunId('52046231895', null, true))).toBe(true);
    expect(visible.test(walkRunId('52046231895', 390, false))).toBe(true);
    expect(visible.test(walkRunId('52046231895', null, false))).toBe(false);
  });

  it('prints only fixed step names and one result', async () => {
    const { lines, passed } = run();
    expect(await passed).toBe(true);
    expect(lines).toEqual([
      'step: homepage',
      'step: other step',
      'step: admission decided',
      'other accounts: not checked',
      'result: admitted; the page is private until ownership is confirmed',
      'test account: released for cleanup',
    ]);
  });

  it('prints a known search answer; a listed artist passes only when found', () => {
    const done = accounts => [...steps, { title: 'account search', accounts }];
    const line = accounts => publicReport(done(accounts), 0).lines.at(-2);
    expect(line('found')).toBe('other accounts: found');
    expect(line(TOKEN)).toBe('other accounts: not checked');
    expect(listedArtistReport(done('found'), 0).passed).toBe(true);
    expect(listedArtistReport(done('nothing listed'), 0).passed).toBe(false);
  });

  it('never prints an error, and still releases the account', async () => {
    const { lines, deps, passed } = run({
      walk: async () => {
        throw new Error(`${EMAIL} ${CODE} ${TOKEN}`);
      },
    });
    expect(await passed).toBe(false);
    expect(lines).toEqual([
      'result: failed',
      'test account: released for cleanup',
    ]);
    expect(deps.lease).toHaveBeenLastCalledWith('release', {
      leaseId: 'lease-1',
      releaseToken: TOKEN,
    });
  });

  it('says so when the lease could not be released', async () => {
    const { lines, passed } = run({
      lease: async action => {
        if (action === 'release') throw new Error(TOKEN);
        return { email: EMAIL, leaseId: 'lease-1', releaseToken: TOKEN };
      },
    });
    expect(await passed).toBe(true);
    expect(lines.at(-1)).toBe(
      'test account: not released; its lease expires within 2 hours'
    );
  });

  it('stops before leasing or signing up when no test artist is free', async () => {
    const { lines, deps, passed } = run({
      selectArtist: async () => {
        throw new Error('taken');
      },
    });
    expect(await passed).toBe(false);
    expect(deps.lease).not.toHaveBeenCalled();
    expect(deps.walk).not.toHaveBeenCalled();
    expect(lines).toEqual([
      'result: stopped before sign-up; no test artist confirmed free',
    ]);
  });

  it.each([
    [undefined, 0],
    [[{ title: 'admission decided', admission: EMAIL }], 0],
    [steps, 1],
    [steps, null],
  ])('reports failed for a missing, unknown or failed walk', (given, code) => {
    const report = publicReport(given, code);
    expect(report.passed).toBe(false);
    expect(report.lines.at(-1)).toBe('result: failed');
  });
});

describe('manual first-customer pictures', () => {
  const env = {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_WORKFLOW: 'Staging release pictures',
    GITHUB_REPOSITORY: 'JovieInc/Jovie',
    GITHUB_REF: 'refs/heads/main',
    CUSTOMER_WIDTH: '390',
  };
  it('requires the trusted dispatch and a fixed viewport', () => {
    expect(customerWidth({})).toBe(0);
    expect(customerWidth(env)).toBe(390);
    expect(customerWidth({ ...env, CUSTOMER_WIDTH: '1440' })).toBe(1440);
    for (const overrides of [
      { GITHUB_EVENT_NAME: 'pull_request' },
      { GITHUB_REPOSITORY: 'other/Jovie' },
      { GITHUB_REF: 'refs/heads/other' },
      { CUSTOMER_WIDTH: '1470' },
    ]) {
      expect(() => customerWidth({ ...env, ...overrides })).toThrow();
    }
  });
  it('blocks audience writes, approvals and Stripe confirmation', () => {
    for (const path of [
      '/api/audience/visit',
      '/api/profile/view',
      '/api/admin/approve',
      '/api/analytics/pageview',
    ]) {
      expect(blocked(new URL(path, 'https://jov.ie'))).toBe(true);
    }
    expect(
      blocked(
        new URL('https://api.stripe.com/v1/payment_intents/example/confirm')
      )
    ).toBe(true);
    expect(blocked(new URL('https://jov.ie/app/contacts?tab=audience'))).toBe(
      false
    );
  });
  it('accepts only a live hosted checkout URL', () => {
    const live = 'https://checkout.stripe.com/c/pay/cs_live_fixture';
    expect(isLiveCheckout(new URL(live))).toBe(true);
    // Seen on jov.ie on 2026-12-26: a paying page the walk called a failure.
    expect(isLiveCheckout(new URL(live.replace('/c/', '/g/')))).toBe(true);
    for (const other of [
      live.replace('/c/', '/x/'),
      live.replace('live', 'test'),
      live.replace('.com/', '.com.example/'),
      live + '/confirm',
    ]) {
      expect(isLiveCheckout(new URL(other))).toBe(false);
    }
  });
  it('requires every stop in order and reports a private page and missing email evidence', () => {
    const steps = [
      'homepage',
      'who are you step',
      'artist catalog preview',
      'handle confirmed',
      'signup otp step',
      'signed in',
      'app filled',
      'audience',
      'pricing',
      'monthly offer',
      'stripe checkout',
      'profile live',
    ].map(title => ({ title, url: TOKEN }));
    expect(customerReport(steps, 0).passed).toBe(true);
    expect(customerReport(steps.slice(1), 0).passed).toBe(false);
    expect(customerReport(steps, 1).passed).toBe(false);
    steps.at(-1).title = 'page still private';
    const report = customerReport([...steps, { title: EMAIL, url: CODE }], 0);
    expect(report.passed).toBe(true);
    expect(report.result).toBe('page still private');
    expect(report.lines.join(' ')).toContain('Email delivery: not proven');
    expect(report.lines.join(' ')).toContain('page still private');
    for (const value of [EMAIL, CODE, TOKEN])
      expect(report.lines.join(' ')).not.toContain(value);
  });
});

describe('first-customer stops', () => {
  const PRICE = 'price_fixture';
  function browser({ ok = true, goesTo, priceId = PRICE }) {
    const route = {
      request: () => ({
        method: () => 'POST',
        postDataJSON: () => ({ priceId }),
      }),
      abort: vi.fn(),
      continue: vi.fn(),
    };
    let handler;
    const page = {
      route: vi.fn(async (_url, fn) => {
        handler = fn;
      }),
      // Leaving for Stripe discards the body, so reading it must never matter.
      waitForResponse: vi.fn(async () => ({
        ok: () => ok,
        json: () => {
          throw new Error('Response body is unavailable for redirect');
        },
      })),
      waitForURL: vi.fn(async matches => {
        if (!matches(new URL(goesTo))) throw new Error('Timeout 30000ms');
      }),
    };
    return { page, route, start: { click: vi.fn(async () => handler(route)) } };
  }
  it('follows the browser to live Stripe without reading the discarded answer', async () => {
    const { page, route, start } = browser({
      goesTo: 'https://checkout.stripe.com/c/pay/cs_live_fixture',
    });
    await openLiveCheckout(page, start, PRICE);
    expect(route.continue).toHaveBeenCalledOnce();
  });
  it.each([
    [
      'a claim page',
      { goesTo: 'https://jov.ie/claim' },
      'stripe page load',
      'timeout',
    ],
    [
      'a refused checkout',
      { ok: false, goesTo: 'https://jov.ie/onboarding/checkout' },
      'checkout answer not ok',
      'check failed',
    ],
    [
      'another price',
      {
        priceId: 'price_other',
        goesTo: 'https://checkout.stripe.com/c/pay/cs_live_fixture',
      },
      'checkout answer not ok',
      'check failed',
    ],
  ])('names the stop for %s', async (_name, options, stage, kind) => {
    const { page, start } = browser(options);
    const error = await openLiveCheckout(page, start, PRICE).catch(e => e);
    const failure = customerFailure(error);
    expect(failure).toEqual({ title: 'stopped', stage, kind });
    const report = customerReport([{ title: 'monthly offer' }, failure], 1);
    expect(report.passed).toBe(false);
    expect(report.lines).toContain(`Stopped at: ${stage} (${kind})`);
  });
  it('acts again when a streamed page swapped, and only then', async () => {
    const swapped = new Error('Element is not attached to the DOM');
    const once = vi.fn().mockRejectedValueOnce(swapped).mockResolvedValue('ok');
    await expect(steady(once)).resolves.toBe('ok');
    const always = vi.fn().mockRejectedValue(swapped);
    await expect(steady(always)).rejects.toBe(swapped);
    expect(always).toHaveBeenCalledTimes(3);
    const slow = vi.fn().mockRejectedValue(new Error('Timeout 30000ms'));
    await expect(steady(slow)).rejects.toThrow('Timeout');
    expect(slow).toHaveBeenCalledOnce();
  });
  it('never prints words from the error or an unknown stop', () => {
    const lines = customerReport(
      [
        customerFailure(new Error(`${EMAIL} ${TOKEN} ${CODE}`)),
        { title: 'stopped', stage: EMAIL, kind: TOKEN },
      ].reverse(),
      1
    ).lines.join(' ');
    expect(lines).toContain('Stopped at: unknown (other error)');
    for (const value of [EMAIL, CODE, TOKEN])
      expect(lines).not.toContain(value);
  });
});

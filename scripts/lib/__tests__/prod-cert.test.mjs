import { describe, expect, it, vi } from 'vitest';
import {
  fileDesignFixIssues,
  fileOverallIssue,
  fileSurfaceIssues,
  postReceipts,
  stripEvidenceOnlyKeys,
} from '../../prod-cert.mjs';
import {
  buildReceipt,
  certificationVerdict,
  EXPECTED_BROWSER_CHECKS,
  runCheck,
  runProductionCertification,
  SURFACE_IDS,
  statusFromChecks,
} from '../prod-cert.mjs';
import { PEN_IDS } from './fixtures/pen-green-env.mjs';

import { check, fakeFetch, SHA, T } from './fixtures/prod-cert-fakes.mjs';

describe('statusFromChecks', () => {
  it('failed beats blocked beats passed, and no checks is never a pass', () => {
    expect(
      statusFromChecks([check('passed'), check('failed'), check('blocked')])
    ).toBe('failed');
    expect(statusFromChecks([check('passed'), check('blocked')])).toBe(
      'blocked'
    );
    expect(statusFromChecks([check('passed')])).toBe('passed');
    expect(statusFromChecks([])).toBe('blocked');
  });
});

describe('runCheck', () => {
  it('records an exception as a failed check with timestamps', async () => {
    const result = await runCheck('x', async () => {
      throw new Error('nope\nstack');
    });
    expect(result).toMatchObject({
      id: 'x',
      status: 'failed',
      summary: 'nope',
    });
    expect(Date.parse(result.endedAt)).toBeGreaterThanOrEqual(
      Date.parse(result.startedAt)
    );
  });
});

describe('buildReceipt', () => {
  it('carries the blocker reasons and screen ids', () => {
    const receipt = buildReceipt({
      surface: 'chat',
      checks: [
        check('passed', 'composer-ready'),
        check('blocked', 'first-reply'),
      ],
      sha: SHA,
      startedAt: T,
      endedAt: T,
    });
    expect(receipt.status).toBe('blocked');
    expect(receipt.blocker).toContain('first-reply');
    expect(receipt.screenIds).toEqual(['web.chat']);
  });
});

describe('runProductionCertification', () => {
  it('emits one receipt per surface in launch order, bound to the served sha', async () => {
    const { receipts, served } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'not-configured',
    });
    expect(served.sha).toBe(SHA);
    expect(receipts.map(r => r.surface)).toEqual(SURFACE_IDS);
    expect(receipts.every(r => r.sha === SHA)).toBe(true);
    expect(receipts.find(r => r.surface === 'landing').status).toBe('passed');
    const signin = receipts.find(r => r.surface === 'signup-signin');
    expect(signin.status).toBe('blocked');
    expect(signin.blocker).toContain('not configured');
    const smartlink = receipts.find(r => r.surface === 'smartlink');
    expect(smartlink.checks.map(c => c.id)).toEqual([
      'release-link-resolves',
      'release-og-image',
      'click-analytics-capture',
    ]);
    expect(smartlink.looks.checks.map(c => c.id)).toEqual(PEN_IDS);
  });

  it('fails a surface whose page 500s', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch({ failPath: '/claim' }),
    });
    const claim = receipts.find(r => r.surface === 'claim');
    expect(claim.status).toBe('failed');
    expect(claim.checks.find(c => c.id === 'claim-renders').summary).toContain(
      'HTTP 500'
    );
  });

  it('turns browser steps into passed checks and keeps a failed step failed', async () => {
    const passed = (surface, id) => ({
      surface,
      id,
      status: 'passed',
      startedAt: T,
      endedAt: T,
      summary: 'ok',
    });
    const steps = [
      ...EXPECTED_BROWSER_CHECKS.onboarding.map(id => passed('onboarding', id)),
      {
        surface: 'checkout',
        id: 'checkout-entry-renders',
        status: 'failed',
        startedAt: T,
        endedAt: T,
        summary: 'no plan control',
      },
    ];
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      steps,
      authStatus: 'passed',
    });
    expect(receipts.find(r => r.surface === 'onboarding').status).toBe(
      'passed'
    );
    expect(receipts.find(r => r.surface === 'checkout').status).toBe('failed');
  });

  it('records no evidence for a promoted sha that production is not serving', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch({ sha: 'b'.repeat(40) }),
      expectedSha: SHA,
    });
    expect(receipts.every(r => r.status === 'blocked')).toBe(true);
    expect(receipts[0].blocker).toContain('production serves bbbbbbbb');
    expect(receipts[0].sha).toBe('b'.repeat(40));
  });
});

describe('quality observations', () => {
  it('attaches measured contract observations from the browser run to the surface receipt', async () => {
    const steps = [
      {
        kind: 'observation',
        surface: 'chat',
        contractId: 'conversation.message-echo',
        dimension: 'responsiveness',
        value: 31,
        unit: 'ms',
        sampleSize: 1,
      },
    ];
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      steps,
      authStatus: 'passed',
    });
    expect(receipts.find(r => r.surface === 'chat').observations).toEqual([
      {
        contractId: 'conversation.message-echo',
        dimension: 'responsiveness',
        value: 31,
        unit: 'ms',
        sampleSize: 1,
      },
    ]);
    expect(receipts.find(r => r.surface === 'landing').observations).toEqual(
      []
    );
  });

  it('names the worst load in the check and posts the receipt without samples', async () => {
    const steps = [
      {
        kind: 'observation',
        surface: 'landing',
        contractId: 'jank.worst-frame-ms',
        dimension: 'responsiveness:landing',
        value: 176,
        unit: 'ms',
        sampleSize: 3,
        samples: [376.6, 106, 176],
      },
    ];
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      steps,
      authStatus: 'passed',
    });
    const landing = receipts.find(r => r.surface === 'landing');
    // The evidence route's observation schema is strict: no samples field.
    expect(landing.observations).toEqual([
      {
        contractId: 'jank.worst-frame-ms',
        dimension: 'responsiveness:landing',
        value: 176,
        unit: 'ms',
        sampleSize: 3,
      },
    ]);
    expect(
      landing.checks.find(c => c.id === 'jank.worst-frame-ms').summary
    ).toContain('load judged on the middle of 3; worst load 376.6');
  });
});

describe('fileSurfaceIssues', () => {
  it('upserts one fingerprinted issue per failed surface and closes passed ones', async () => {
    const upsert = vi.fn(async (/** @type {any} */ _issue) => ({ ok: true }));
    const close = vi.fn(async (/** @type {any} */ _issue) => ({ ok: true }));
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch({ failPath: '/claim' }),
    });
    await fileSurfaceIssues(receipts, { deps: { upsert, close } });
    const fp = calls => calls.map(c => c[0].fingerprint).join();
    expect(fp(upsert.mock.calls)).toBe('prod-cert-claim,prod-cert-checkout');
    expect(upsert.mock.calls[0][0].labelKey).toBe('prod-cert-claim');
    expect(fp(close.mock.calls)).toBe('prod-cert-landing');
  });
});

describe('JOV-9822 retries, full green and the overall verdict', () => {
  const step = (surface, id, status, endedAt) => ({
    surface,
    id,
    status,
    startedAt: endedAt,
    endedAt,
    summary: status,
  });
  const allPassedSteps = Object.entries(EXPECTED_BROWSER_CHECKS).flatMap(
    ([surface, ids]) => ids.map(id => step(surface, id, 'passed', T))
  );

  it('keeps the latest attempt of a retried check, so a fail-then-pass passes', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      steps: [
        ...allPassedSteps.filter(s => s.id !== 'checkout-entry-renders'),
        step('checkout', 'checkout-entry-renders', 'failed', T),
        step(
          'checkout',
          'checkout-entry-renders',
          'passed',
          '2026-10-28T20:01:00.000Z'
        ),
      ],
    });
    const checkout = receipts.find(r => r.surface === 'checkout');
    expect(checkout.status).toBe('passed');
    expect(
      checkout.checks.filter(c => c.id === 'checkout-entry-renders')
    ).toHaveLength(1);
  });

  it('a pass followed by a failed retry stays failed', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      steps: [
        ...allPassedSteps.filter(s => s.id !== 'first-reply'),
        step('chat', 'first-reply', 'passed', T),
        step('chat', 'first-reply', 'failed', '2026-10-28T20:01:00.000Z'),
      ],
    });
    expect(receipts.find(r => r.surface === 'chat').status).toBe('failed');
  });

  it('certifies only when all eight surfaces pass on the served sha, with no age limit (JOV-14402)', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      steps: allPassedSteps,
    });
    expect(receipts.every(r => r.status === 'passed')).toBe(true);
    expect(certificationVerdict(receipts, { servedSha: SHA })).toEqual({
      certified: true,
      servedSha: SHA,
      notGreen: [],
    });
    const other = 'b'.repeat(40);
    expect(
      certificationVerdict(receipts, { servedSha: other }).notGreen
    ).toHaveLength(8);
    // A certification belongs to its release: a pass from long ago on the
    // served SHA still certifies it. No clock is read at all.
    const old = receipts.map(r => ({
      ...r,
      startedAt: '2025-01-01T00:00:00.000Z',
      endedAt: '2025-01-01T00:00:01.000Z',
    }));
    expect(certificationVerdict(old, { servedSha: SHA }).certified).toBe(true);
    expect(
      certificationVerdict(receipts.slice(1), { servedSha: SHA }).notGreen
    ).toEqual([{ surface: 'landing', why: 'no receipt' }]);
  });

  it('certifies only the steps it is asked to (JOV-14402 carry)', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      steps: allPassedSteps,
      surfaces: ['chat', 'landing'],
    });
    expect(receipts.map(r => r.surface)).toEqual(['landing', 'chat']);
  });

  it('requires the /start preview and the smartlink capture from the browser run', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      steps: allPassedSteps.filter(
        s => s.id !== 'golden-path-preview-has-release'
      ),
    });
    const claim = receipts.find(r => r.surface === 'claim');
    expect(claim.status).toBe('blocked');
    expect(claim.blocker).toContain('golden-path-preview-has-release');
  });

  it('opens one overall issue when not certified and closes it when certified', async () => {
    const upsert = vi.fn().mockResolvedValue({ ok: true });
    const close = vi.fn().mockResolvedValue({ ok: true });
    await fileOverallIssue(
      {
        certified: false,
        servedSha: SHA,
        notGreen: [{ surface: 'chat', why: 'failed' }],
      },
      { deps: { upsert, close } }
    );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        fingerprint: 'prod-cert-overall',
        description: expect.stringContaining('`chat`: failed'),
      })
    );
    await fileOverallIssue(
      { certified: true, servedSha: SHA, notGreen: [] },
      { deps: { upsert, close } }
    );
    expect(close).toHaveBeenCalledWith(
      expect.objectContaining({ fingerprint: 'prod-cert-overall' })
    );
  });
});

describe('JOV-9625 outcome rework: per-surface browser evidence', () => {
  it('folds telemetry and screenshot steps into the surface receipt', async () => {
    const steps = [
      {
        kind: 'telemetry',
        surface: 'chat',
        consoleErrors: 2,
        networkErrors: 1,
      },
      {
        kind: 'screenshot',
        surface: 'chat',
        format: 'jpeg',
        dataUrl: 'data:image/jpeg;base64,abc',
      },
    ];
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      steps,
      authStatus: 'passed',
    });
    const chat = receipts.find(r => r.surface === 'chat');
    expect(chat.consoleErrorCount).toBe(2);
    expect(chat.networkErrorCount).toBe(1);
    expect(chat.screenshot).toEqual({
      format: 'jpeg',
      dataUrl: 'data:image/jpeg;base64,abc',
    });
    // A surface with no browser evidence records absence, never a zero.
    const landing = receipts.find(r => r.surface === 'landing');
    expect(landing.consoleErrorCount).toBeNull();
    expect(landing.networkErrorCount).toBeNull();
    expect(landing.screenshot).toBeNull();
  });

  it('the latest telemetry and screenshot step for a surface wins', async () => {
    const steps = [
      {
        kind: 'telemetry',
        surface: 'chat',
        consoleErrors: 5,
        networkErrors: 5,
      },
      {
        kind: 'screenshot',
        surface: 'chat',
        format: 'jpeg',
        dataUrl: 'data:image/jpeg;base64,first',
      },
      {
        kind: 'telemetry',
        surface: 'chat',
        consoleErrors: 0,
        networkErrors: 0,
      },
      {
        kind: 'screenshot',
        surface: 'chat',
        format: 'jpeg',
        dataUrl: 'data:image/jpeg;base64,second',
      },
    ];
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      steps,
      authStatus: 'passed',
    });
    const chat = receipts.find(r => r.surface === 'chat');
    expect(chat.consoleErrorCount).toBe(0);
    expect(chat.networkErrorCount).toBe(0);
    expect(chat.screenshot.dataUrl).toBe('data:image/jpeg;base64,second');
  });

  it('folds the admin inventory readback into the landing receipt only (JOV-9625)', async () => {
    const steps = [
      {
        kind: 'readback',
        status: 'blocked',
        detail:
          'GET /api/ovie/certifications returned HTTP 403 — fixture is not an admin',
      },
    ];
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      steps,
      authStatus: 'passed',
    });
    const landing = receipts.find(r => r.surface === 'landing');
    expect(landing.adminInventoryReadback).toEqual({
      status: 'blocked',
      detail:
        'GET /api/ovie/certifications returned HTTP 403 — fixture is not an admin',
    });
    // Evidence only: a blocked readback never turns a surface red.
    expect(landing.status).toBe('passed');
    const chat = receipts.find(r => r.surface === 'chat');
    expect(chat.adminInventoryReadback).toBeNull();
  });

  it('expects the profile edit readback and the fresh-user onboarding step', () => {
    expect(EXPECTED_BROWSER_CHECKS['public-profile']).toContain(
      'profile-edit-save-readback'
    );
    expect(EXPECTED_BROWSER_CHECKS.onboarding).toContain(
      'fresh-user-onboarding-first-value'
    );
  });
});

describe('ledger POST across a served-build schema skew (JOV-9625)', () => {
  const receipt = () =>
    buildReceipt({
      surface: 'landing',
      checks: [check('passed', 'front-door-renders')],
      sha: SHA,
      startedAt: T,
      endedAt: T,
      adminInventoryReadback: { status: 'passed', detail: '8 surfaces' },
    });

  it('stripEvidenceOnlyKeys removes only the allowlisted keys', () => {
    const [stripped] = stripEvidenceOnlyKeys([
      {
        surface: 'landing',
        status: 'passed',
        sha: SHA,
        adminInventoryReadback: { status: 'passed', detail: 'd' },
        screenshot: { format: 'jpeg', dataUrl: 'data:image/jpeg;base64,x' },
      },
    ]);
    expect(stripped).toEqual({
      surface: 'landing',
      status: 'passed',
      sha: SHA,
      screenshot: { format: 'jpeg', dataUrl: 'data:image/jpeg;base64,x' },
    });
    // The original receipt is untouched — the --out file keeps the readback.
    expect(receipt().adminInventoryReadback).toEqual({
      status: 'passed',
      detail: '8 surfaces',
    });
  });

  it('reposts without the evidence-only key when the served ledger predates it', async () => {
    const bodies = [];
    const sentAdminKeys = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        const body = JSON.parse(init.body);
        bodies.push(body);
        sentAdminKeys.push(
          body.receipts.map(r => 'adminInventoryReadback' in r)
        );
        if (bodies.length === 1)
          return new Response(
            JSON.stringify({
              error: 'invalid_receipts',
              unrecognized_keys: ['adminInventoryReadback'],
            }),
            { status: 400, headers: { 'content-type': 'application/json' } }
          );
        return new Response(JSON.stringify({ ok: true, inserted: 8 }), {
          status: 200,
        });
      })
    );
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'test-secret';
    try {
      const result = await postReceipts([receipt()], 'https://jov.ie');
      expect(result).toEqual({ ok: true, inserted: 8 });
      expect(bodies).toHaveLength(2);
      expect(sentAdminKeys[0]).toEqual([true]);
      expect(sentAdminKeys[1]).toEqual([false]);
    } finally {
      process.env.CRON_SECRET = prevSecret;
      vi.unstubAllGlobals();
    }
  });

  it('still fails loudly on a 400 that is not the evidence-key skew', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: 'invalid_receipts', issues: [] }),
            { status: 400, headers: { 'content-type': 'application/json' } }
          )
      )
    );
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'test-secret';
    try {
      await expect(postReceipts([receipt()], 'https://jov.ie')).rejects.toThrow(
        /ledger POST HTTP 400/
      );
      expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
    } finally {
      process.env.CRON_SECRET = prevSecret;
      vi.unstubAllGlobals();
    }
  });
});

describe('two lenses: Pen drift never blocks, it files a design fix', () => {
  const at = '2026-11-28T00:00:00.000Z';
  const mk = (id, status) => ({
    id,
    status,
    startedAt: at,
    endedAt: at,
    summary: `${id} ${status}`,
  });
  it('keeps a working surface passed while its Pen match fails', () => {
    const receipt = buildReceipt({
      surface: 'landing',
      checks: [
        mk('landing-renders', 'passed'),
        mk('pen.design-exists', 'passed'),
        mk('pen.matches-production', 'failed'),
      ],
      sha: 'a'.repeat(40),
      startedAt: at,
      endedAt: at,
    });
    expect(receipt.status).toBe('passed');
    expect(receipt.checks.map(c => c.id)).toEqual(['landing-renders']);
    expect(receipt.looks.status).toBe('failed');
  });
  it('upserts one design-fix issue on drift and closes it on a match', async () => {
    const calls = [];
    const deps = {
      upsert: async a => {
        calls.push(['upsert', a.fingerprint, a.title]);
        return { ok: true };
      },
      close: async a => {
        calls.push(['close', a.fingerprint]);
        return { ok: true };
      },
    };
    const sha = 'b'.repeat(40);
    await fileDesignFixIssues(
      [
        {
          surface: 'chat',
          sha,
          looks: {
            status: 'failed',
            checks: [mk('pen.matches-production', 'failed')],
          },
        },
        {
          surface: 'landing',
          sha,
          looks: {
            status: 'passed',
            checks: [mk('pen.matches-production', 'passed')],
          },
        },
        { surface: 'claim', sha, looks: null },
      ],
      { deps }
    );
    expect(calls).toEqual([
      ['upsert', 'prod-looks-chat', 'Production does not match Pen: chat'],
      ['close', 'prod-looks-landing'],
    ]);
  });
});

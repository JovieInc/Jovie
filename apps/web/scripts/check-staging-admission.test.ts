// @vitest-environment node
import type { Page } from 'playwright';
import { expect, it, vi } from 'vitest';
import { SHARED_E2E_ARTIST_POOL } from '@/lib/synthetic/prodcert-artist-fixture';
import {
  checkAdmission,
  runAdmissionCli,
  verifyAdmission,
} from './check-staging-admission';
import { reconcileAdmission } from './staging-release-fixture-reconcile';

const sql = vi.hoisted(() => vi.fn());
vi.mock('@neondatabase/serverless', () => ({ neon: () => sql }));

it('seeds 1,000 places only on isolated staging and never refills used places', async () => {
  const env = {
    JOVIE_ENV: 'staging',
    PROD_DATABASE_HOST: 'ep-prod.example.test',
    DATABASE_URL: 'postgresql://ep-prod-pooler.example.test/db',
  };
  await expect(reconcileAdmission(env)).rejects.toThrow(/isolation/);
  expect(sql).not.toHaveBeenCalled();
  sql.mockResolvedValueOnce([]);
  await reconcileAdmission({
    ...env,
    DATABASE_URL: 'postgresql://ep-stage.example.test/db',
  });
  const statement = sql.mock.calls[0][0].join('');
  expect(statement).toContain('VALUES (1, true, 1000, 1,');
  expect(statement).toContain('ON CONFLICT (id) DO UPDATE');
  expect(statement.split('DO UPDATE')[1]).not.toMatch(
    /auto_accepted_today|auto_accept_resets_at/
  );
});

function decisionProbe(decision: () => unknown, status = 200) {
  let handle = '';
  const control = {
    fill: async (value: string) => {
      handle = value;
    },
    press: vi.fn(),
    click: vi.fn(),
    waitFor: vi.fn(),
    isVisible: () => true,
    or: () => control,
  };
  const page = {
    setDefaultTimeout: vi.fn(),
    goto: async () => ({ ok: () => true }),
    url: () => 'https://staging.jov.ie/start',
    locator: () => control,
    getByTestId: () => control,
    getByLabel: () => control,
    getByText: () => control,
    waitForResponse: async () => ({
      ok: () => status >= 200 && status < 300,
      status: () => status,
      text: async () =>
        'data: ' +
        JSON.stringify({
          output: {
            action: 'propose_next_step',
            claimHandle: handle,
            decision: decision(),
          },
        }),
    }),
  } as unknown as Page;
  return vi.fn(() => checkAdmission(page, SHARED_E2E_ARTIST_POOL));
}

it('requires instant access on the confirmed handle and reports the hold', async () => {
  let kind = 'waitlist';
  const probe = decisionProbe(() => ({
    kind,
    goldenPathHold: 'hold_auto_accept_disabled',
  }));
  await expect(verifyAdmission(probe)).rejects.toThrow(
    'hold_auto_accept_disabled'
  );
  expect(probe).toHaveBeenCalledTimes(1);
  kind = 'unexpected';
  await expect(verifyAdmission(probe)).rejects.toThrow('got unexpected');
  expect(probe).toHaveBeenCalledTimes(2);
  kind = 'instant_access';
  await expect(probe()).resolves.toBeUndefined();
});

it('reports a startup failure without logging the loader error', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const code = await runAdmissionCli(async () => {
      throw new Error('private loader detail');
    });
    expect(code).toBe(1);
    expect(error.mock.calls).toEqual([['::error::admission_startup_failed']]);
  } finally {
    error.mockRestore();
  }
});

it.each([
  {
    decision: { kind: 'waitlist', rationale: 'signup_undecided' },
    status: 200,
    expected: 'got waitlist reason=signup_undecided',
  },
  {
    decision: {
      kind: 'private\n::warning::injected',
      goldenPathHold: 'hold_capacity_full%0Aprivate',
      rationale: 'private',
    },
    status: 200,
    expected: 'got unexpected reason=unknown',
  },
  {
    decision: { kind: 'instant_access' },
    status: 403,
    expected: 'got instant_access reason=unknown',
  },
  {
    decision: undefined,
    status: 200,
    expected: 'got unexpected reason=unknown',
  },
])(
  'blocks once with safe codes: $status $expected',
  async ({ decision, status, expected }) => {
    const probe = decisionProbe(() => decision, status);
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      expect(await runAdmissionCli(async () => probe)).toBe(1);
      expect(probe).toHaveBeenCalledTimes(1);
      expect(log.mock.calls).toEqual([['::notice::admission_probe_started']]);
      expect(error.mock.calls).toEqual([
        [`::error::admission_rejected HTTP ${status} ${expected}`],
      ]);
    } finally {
      error.mockRestore();
      log.mockRestore();
    }
  }
);

it('retries a transient artist lookup once and accepts a successful second check', async () => {
  const probe = vi
    .fn()
    .mockRejectedValueOnce(new Error('artist lookup offline'))
    .mockResolvedValueOnce(undefined);
  await verifyAdmission(probe);
  expect(probe).toHaveBeenCalledTimes(2);
});

it('warns without stopping release after two click timeouts', async () => {
  const probe = vi.fn().mockRejectedValue(new Error('click timed out'));
  const warning = vi.spyOn(console, 'warn');
  try {
    await expect(verifyAdmission(probe)).resolves.toBeUndefined();
    expect(probe).toHaveBeenCalledTimes(2);
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('::warning::')
    );
  } finally {
    warning.mockRestore();
  }
});

// @vitest-environment node
import type { Page } from 'playwright';
import { expect, it, vi } from 'vitest';
import { checkAdmission, verifyAdmission } from './check-staging-admission';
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

it('requires instant access on the confirmed handle and reports the hold', async () => {
  let handle = '';
  let kind = 'waitlist';
  let goldenPathHold: string | undefined = 'hold_auto_accept_disabled';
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
      ok: () => true,
      status: () => 200,
      text: async () =>
        'data: ' +
        JSON.stringify({
          output: {
            action: 'propose_next_step',
            claimHandle: handle,
            decision: { kind, goldenPathHold, rationale: 'signup_undecided' },
          },
        }),
    }),
  } as unknown as Page;
  const probe = vi.fn(() => checkAdmission(page));
  await expect(verifyAdmission(probe)).rejects.toThrow(
    'hold_auto_accept_disabled'
  );
  expect(probe).toHaveBeenCalledTimes(1);
  goldenPathHold = undefined;
  const warning = vi.spyOn(console, 'warn');
  try {
    await verifyAdmission(probe);
    expect(probe).toHaveBeenCalledTimes(3);
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('::warning::')
    );
  } finally {
    warning.mockRestore();
  }
  kind = 'unexpected';
  await expect(verifyAdmission(probe)).rejects.toThrow('got unexpected');
  expect(probe).toHaveBeenCalledTimes(4);
  kind = 'instant_access';
  await expect(checkAdmission(page)).resolves.toBeUndefined();
});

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

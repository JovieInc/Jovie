// @vitest-environment node
import type { Page } from 'playwright';
import { expect, it, vi } from 'vitest';
import { checkAdmission } from './check-staging-admission';
import { reconcileAdmission } from './staging-release-fixture-reconcile';

const sql = vi.hoisted(() => vi.fn());
vi.mock('@neondatabase/serverless', () => ({ neon: () => sql }));

it('only seeds isolated staging and never refills used places', async () => {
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
  expect(statement).toContain('VALUES (1, true, 10, 1,');
  expect(statement).toContain('ON CONFLICT (id) DO UPDATE');
  expect(statement.split('DO UPDATE')[1]).not.toMatch(
    /auto_accepted_today|auto_accept_resets_at/
  );
});

it('requires instant access on the confirmed handle and reports the hold', async () => {
  let handle = '';
  let kind = 'waitlist';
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
            decision: { kind, goldenPathHold: 'hold_auto_accept_disabled' },
          },
        }),
    }),
  } as unknown as Page;
  await expect(checkAdmission(page)).rejects.toThrow(
    'hold_auto_accept_disabled'
  );
  kind = 'instant_access';
  await expect(checkAdmission(page)).resolves.toBeUndefined();
});

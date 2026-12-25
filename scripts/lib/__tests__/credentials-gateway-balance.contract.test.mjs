import { describe, expect, it } from 'vitest';
import {
  GATEWAY_SPEND_ID as id,
  runCheck,
} from '../../credentials-spend-check.mjs';

const now = () => Date.parse('2026-12-25T06:00:00Z');
const old = '2026-10-25T02:42:00Z';
function check(observedAt, balance, balanceUsd = -0.01) {
  return runCheck({
    now,
    live: true,
    env: balance === undefined ? {} : { AI_GATEWAY_API_KEY: 'fixture' },
    codexPath: '/nonexistent',
    fetchImpl: async () =>
      new Response(JSON.stringify({ balance, total_used: '20' })),
    registry: {
      credentials: {
        schema: 'jovie.credentials-registry/v1',
        credentials: [],
        stores: [],
      },
      spend: {
        schema: 'jovie.spend-ledger/v1',
        providers: [
          {
            id,
            snapshot: { observedAt, balanceUsd },
            burnPerDayUsd: { value: 2.04 },
          },
        ],
      },
    },
  });
}
describe('Gateway runway alerts', () => {
  it.each([old, 'invalid', '2026-12-22T05:59:59Z'])(
    'pages on unknown balance after %s',
    async stamp => {
      const report = await check(stamp, undefined);
      expect(report.spend[0]).toMatchObject({
        live: false,
        balanceUsd: null,
        runwayDays: null,
      });
      for (const type of ['runway', 'runway-page']) {
        const finding = report.findings.find(
          row => row.fingerprint === 'spend-' + type + ':' + id
        );
        expect(finding).toMatchObject({
          severity: 'critical',
          runwayDays: null,
        });
        expect(finding.message).toMatch(
          /balance.*unknown.*read-gateway-credits.*no-gateway-token/i
        );
        expect(finding.message).not.toMatch(/\$|0 days/);
        expect(
          report.plans.find(plan => plan.fingerprint === finding.fingerprint)
            ?.title
        ).toMatch(/unknown.*read-gateway-credits/i);
      }
    }
  );
  it('keeps a recent snapshot and a real live zero actionable', async () => {
    for (const report of [
      await check('2026-12-22T06:00:00Z', undefined, 1),
      await check(old, '0'),
    ]) {
      expect(report.findings).toContainEqual(
        expect.objectContaining({
          type: 'runway-page',
          severity: 'critical',
          runwayDays: expect.any(Number),
        })
      );
    }
  });
  it('clears the page on a healthy live balance', async () => {
    const report = await check(old, '100');
    expect(report.findings.some(row => row.type.startsWith('runway'))).toBe(
      false
    );
  });
  it('does not coerce a malformed live balance to zero', async () => {
    const report = await check(old, null);
    expect(report.run.reads.gatewayCredits).toBe('gateway-credits-unparsed');
    expect(report.spend[0].balanceUsd).toBeNull();
  });
});

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { getTableConfig, getViewConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { growthCostReportSql } from '../../../../../../scripts/db/growth-cost-report.mjs';
import { loadLoops } from '../../../../../../scripts/lib/growth-registry.mjs';
import {
  growthCosts,
  growthEnvelopes,
  growthOutcomes,
} from '../../../../drizzle/growth-schema';

const migration = readFileSync(
  join(__dirname, '../../../../drizzle/migrations/0196_growth_cost_ledger.sql'),
  'utf8'
);
const registry = loadLoops(resolve(__dirname, '../../../../../..'));
let db: PGlite;

describe('growth cost ledger and outcomes', () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE TABLE acquisition_journeys (
        id text PRIMARY KEY, first_touch jsonb, consent_revoked_at timestamp
      );
      CREATE TABLE acquisition_journey_stages (
        acquisition_id text REFERENCES acquisition_journeys, stage text,
        occurred_at timestamptz, PRIMARY KEY (acquisition_id, stage)
      );
    `);
    await db.exec(migration);
  }, 60_000);

  afterAll(async () => db.close());

  it('installs the keys, budget checks and invoker view declared in the migration schema', async () => {
    const costs = getTableConfig(growthCosts);
    const envelopes = getTableConfig(growthEnvelopes);
    const view = getViewConfig(growthOutcomes);
    const expectedConstraints = [costs, envelopes].flatMap(table => [
      ...table.primaryKeys.map(key => key.getName()),
      ...table.checks.map(check => check.name),
    ]);
    const constraints = await db.query<{ conname: string }>(
      "SELECT conname FROM pg_constraint WHERE contype IN ('p', 'c') AND conrelid IN ('growth_costs'::regclass, 'growth_envelopes'::regclass)"
    );
    expect(constraints.rows.map(row => row.conname).sort()).toEqual(
      expectedConstraints.sort()
    );
    const result = await db.query<{ reloptions: string[] }>(
      'SELECT reloptions FROM pg_class WHERE oid = $1::regclass',
      [view.name]
    );
    expect(view.with?.securityInvoker).toBe(true);
    expect(result.rows[0]?.reloptions).toContain('security_invoker=true');
  });

  it('deduplicates by source and kind and refuses ledger mutations', async () => {
    await db.exec(`
      INSERT INTO growth_costs VALUES ('jovie', 'unattributed', 'ai_compute', 123, 'gateway:day', now() - interval '1 day');
      INSERT INTO growth_costs VALUES ('jovie', 'unattributed', 'ai_compute', 999, 'gateway:day', now() - interval '1 day')
      ON CONFLICT (source_ref, kind) DO NOTHING;
    `);

    await expect(
      db.exec('UPDATE growth_costs SET amount_cents = 0')
    ).rejects.toThrow('append-only');
    await expect(db.exec('DELETE FROM growth_costs')).rejects.toThrow(
      'append-only'
    );
    await expect(db.exec('TRUNCATE growth_costs')).rejects.toThrow(
      'append-only'
    );

    const { rows } = await db.query('SELECT amount_cents FROM growth_costs');
    expect(rows).toEqual([{ amount_cents: 123 }]);
    const envelope = await db.query(`
      SELECT monthly_cents, per_channel_daily_cents, approved_by,
             extract(epoch FROM expires_at - approved_at)::int / 86400 AS days
      FROM growth_envelopes WHERE tenant = 'jovie'
    `);
    expect(envelope.rows).toEqual([
      {
        monthly_cents: 15000,
        per_channel_daily_cents: 500,
        approved_by: 'Tim',
        days: 30,
      },
    ]);
  });

  it('reads live outcome counts and includes loops without activity', async () => {
    await db.exec(`
      INSERT INTO acquisition_journeys VALUES
        ('real', '{"campaign":"VIA-JOVIE-FOOTER"}', NULL),
        ('probe', '{"campaign":"via-jovie-footer","synthetic":true}', NULL),
        ('unknown', '{"campaign":"unregistered"}', NULL),
        ('revoked', '{"campaign":"via-jovie-footer"}', now()),
        ('old', '{"campaign":"via-jovie-footer"}', NULL);
      INSERT INTO acquisition_journey_stages VALUES
        ('real', 'waitlist-join', now() - interval '2 days'),
        ('real', 'claimed', now() - interval '1 day'),
        ('real', 'paid', now() + interval '1 day'),
        ('probe', 'waitlist-join', now() - interval '1 day'),
        ('unknown', 'paid', now() - interval '1 day'),
        ('revoked', 'paid', now() - interval '1 day'),
        ('old', 'paid', now() - interval '91 days');
    `);

    const { rows } = await db.query(growthCostReportSql(registry));
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          channel_id: 'via-jovie-footer',
          signups: 1,
          activated: 1,
          paid: 0,
        }),
        expect.objectContaining({
          channel_id: 'seo-gsc-pages',
          cost_rows: 0,
          signups: 0,
          activated: 0,
          paid: 0,
        }),
        expect.objectContaining({ channel_id: 'unattributed', paid: 1 }),
      ])
    );
    await expect(db.exec('DELETE FROM growth_outcomes')).rejects.toThrow();
  });
});

// @vitest-environment node
/**
 * Referral commissions and churn against real Postgres (PGlite with every
 * production migration). charge.refunded, invoice.paid, subscription
 * activation and churn are separate Stripe events that arrive in any order and
 * run concurrently. Cases mirror the referral flow of
 * scripts/formal/models/refund-ordering.tla.ts; a concurrent step is injected
 * at the point between two statements where the model found the race.
 */
import type { PGlite } from '@electric-sql/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const hoisted = vi.hoisted(() => ({
  db: null as unknown,
  betweenStatements: null as null | (() => void),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return hoisted.db;
  },
}));
vi.mock('@/lib/referrals/config', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/referrals/config')>();
  const between = () => {
    const step = hoisted.betweenStatements;
    hoisted.betweenStatements = null;
    step?.();
  };
  return {
    ...actual,
    // Each runs between a read and the write that depends on it.
    calculateCommission: (amount: number, rate: number) => {
      between();
      return actual.calculateCommission(amount, rate);
    },
    calculateExpiryDate: (from: Date, months: number) => {
      between();
      return actual.calculateExpiryDate(from, months);
    },
  };
});

import {
  activateReferral,
  expireReferralOnChurn,
  recordCommission,
  reverseReferralCommission,
} from '@/lib/referrals/service';
import {
  createMigratedPglite,
  insertRow,
} from '@/tests/helpers/ledger-race-pglite';

const REFERRED = '55555555-5555-4555-8555-555555555555';
const REFERRER = '66666666-6666-4666-8666-666666666666';
const REFERRAL_ID = '77777777-7777-4777-8777-777777777777';
const INVOICE = 'in_referral_1';
let client: PGlite;

beforeAll(async () => {
  const migrated = await createMigratedPglite();
  client = migrated.client;
  hoisted.db = migrated.db;
}, 280_000);

afterAll(async () => client.close());

async function seedReferral(status: 'pending' | 'active') {
  await client.exec(`
    DELETE FROM referral_commissions;
    DELETE FROM referral_commission_reversals;
    DELETE FROM referrals;`);
  await insertRow(client, 'referrals', {
    id: REFERRAL_ID,
    referrer_user_id: REFERRER,
    referred_user_id: REFERRED,
    status,
    expires_at: status === 'active' ? '2099-01-01T00:00:00Z' : null,
  });
}

beforeEach(() => {
  hoisted.betweenStatements = null;
});

const invoicePaid = () =>
  recordCommission({
    referredUserId: REFERRED,
    stripeInvoiceId: INVOICE,
    paymentAmountCents: 2000,
    currency: 'usd',
  });

async function commissionStatuses() {
  const { rows } = await client.query<{ status: string }>(
    'SELECT status FROM referral_commissions WHERE stripe_invoice_id = $1',
    [INVOICE]
  );
  return rows.map(row => row.status);
}
async function referralStatus() {
  const { rows } = await client.query<{ status: string }>(
    'SELECT status FROM referrals WHERE id = $1',
    [REFERRAL_ID]
  );
  return rows[0].status;
}

describe('referral commissions in any event order', () => {
  it('a refund handled before invoice.paid leaves no payable commission', async () => {
    await seedReferral('active');

    await reverseReferralCommission(INVOICE);
    const result = await invoicePaid();

    expect(result).toBeNull();
    expect(await commissionStatuses()).not.toContain('pending');
  });

  it('a refund racing invoice.paid leaves no payable commission', async () => {
    await seedReferral('active');
    let reversal: Promise<void> | null = null;
    hoisted.betweenStatements = () => {
      reversal = reverseReferralCommission(INVOICE);
    };

    await invoicePaid();
    await reversal;

    expect(await commissionStatuses()).not.toContain('pending');
  });

  it('a redelivered invoice.paid honours a reversal recorded after its insert', async () => {
    await seedReferral('active');
    await insertRow(client, 'referral_commissions', {
      referral_id: REFERRAL_ID,
      referrer_user_id: REFERRER,
      stripe_invoice_id: INVOICE,
      amount_cents: 1000,
      status: 'pending',
    });
    await insertRow(client, 'referral_commission_reversals', {
      stripe_invoice_id: INVOICE,
    });

    await invoicePaid();

    expect(await commissionStatuses()).toEqual(['cancelled']);
  });

  it('an invoice without a refund still earns its commission', async () => {
    await seedReferral('active');

    const result = await invoicePaid();

    expect(result).toEqual({ commissionCents: 1000 });
    expect(await commissionStatuses()).toEqual(['pending']);
  });
});

describe('referral churn is terminal', () => {
  it('a churn between activation read and write keeps the referral churned', async () => {
    await seedReferral('pending');
    let churn: Promise<void> | null = null;
    hoisted.betweenStatements = () => {
      churn = expireReferralOnChurn(REFERRED);
    };

    await activateReferral(REFERRED);
    await churn;

    expect(await referralStatus()).toBe('churned');
  });

  it('activates a pending referral', async () => {
    await seedReferral('pending');

    await activateReferral(REFERRED);

    expect(await referralStatus()).toBe('active');
  });
});

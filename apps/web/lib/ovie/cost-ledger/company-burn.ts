import { z } from 'zod';
import {
  COST_LEDGER_RECONCILIATION_STATES,
  COST_LEDGER_SOURCE_KINDS,
} from './contract';

export const COMPANY_BURN_KEY = 'ovie:finance:burn-ledger:v1';

const dayMs = 86_400_000;
const lineSchema = z.object({
  id: z.string().min(1),
  vendor: z.string().min(1),
  kind: z.enum(['subscription', 'metered', 'seat', 'domain']),
  funding: z.enum(['cash', 'credit']),
  monthlyCents: z.number().int().nonnegative().nullable(),
  source: z.enum(COST_LEDGER_SOURCE_KINDS),
  lastReadAt: z.string().datetime({ offset: true }).nullable(),
  lastChargeStatus: z.enum(['paid', 'declined', 'retried-paid', 'unknown']),
  unreadableReason: z.string().min(1).nullish(),
  evidenceState: z.enum(COST_LEDGER_RECONCILIATION_STATES),
});

const snapshotSchema = z.object({
  lines: z.array(lineSchema).min(1),
});

export function decodeCompanyBurn(value: unknown, now: Date) {
  const result = snapshotSchema.safeParse(value);
  if (!result.success) return null;

  const ids = new Set<string>();
  const lines = result.data.lines.map(line => {
    ids.add(line.id);
    const elapsed = line.lastReadAt
      ? now.getTime() - Date.parse(line.lastReadAt)
      : null;
    const ageDays = elapsed === null ? null : Math.floor(elapsed / dayMs);
    const freshnessDays = line.kind === 'metered' ? 2 : 35;
    const evidenceState =
      elapsed === null
        ? 'unknown'
        : elapsed > freshnessDays * dayMs
          ? 'stale'
          : line.evidenceState;

    return { ...line, ageDays, evidenceState };
  });
  if (
    ids.size !== lines.length ||
    lines.some(line => (line.ageDays ?? 0) < 0)
  ) {
    return null;
  }

  function total(funding: 'cash' | 'credit') {
    const measured = lines.filter(
      line => line.funding === funding && line.monthlyCents !== null
    );
    if (measured.length === 0) return null;
    return measured.reduce((sum, line) => sum + (line.monthlyCents ?? 0), 0);
  }

  const cashMonthlyCents = total('cash');
  const creditMonthlyCents = total('credit');
  if (
    [cashMonthlyCents, creditMonthlyCents].some(
      amount => amount !== null && !Number.isSafeInteger(amount)
    )
  ) {
    return null;
  }

  return {
    lines,
    cashMonthlyCents,
    creditMonthlyCents,
    cashEquivalent: false as const,
    hasIncompleteReadings: lines.some(
      line =>
        line.monthlyCents === null ||
        (line.evidenceState !== 'observed' &&
          line.evidenceState !== 'reconciled') ||
        Boolean(line.unreadableReason)
    ),
  };
}

export type CompanyBurn = NonNullable<ReturnType<typeof decodeCompanyBurn>>;

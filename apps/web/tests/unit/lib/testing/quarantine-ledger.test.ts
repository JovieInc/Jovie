import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildQuarantineLedgerSummary,
  formatQuarantineValidationReport,
  isQuarantineLedgerValid,
  parseQuarantineLedger,
} from '@/lib/testing/quarantine-ledger';
import {
  expiredQuarantineViolations,
  formatQuarantineSlaFailureMessage,
} from '@/lib/testing/quarantine-sla';
import { calendarDeadlineClock } from '@/tests/utils/calendar-deadline-clock';

// Fixture ledgers are read on a fixed clock so their expiry dates never lapse.
const FIXTURE_NOW = new Date(Date.UTC(2026, 5, 13));

/**
 * The committed ledger is read as of its newest entry in required lanes; only
 * the daily time-bomb scan reads its expiry dates against the real clock.
 */
function committedLedgerClock(raw: {
  entries?: readonly { firstSeenAt?: string }[];
}): Date {
  const seen = (raw.entries ?? [])
    .map(entry => Date.parse(`${entry.firstSeenAt}T00:00:00Z`))
    .filter(Number.isFinite);
  return calendarDeadlineClock(new Date(Math.max(0, ...seen)));
}

describe('quarantine ledger', () => {
  it('parses the committed ledger file with required metadata', () => {
    const ledgerPath = resolve(process.cwd(), 'tests/quarantine.json');
    const raw = JSON.parse(readFileSync(ledgerPath, 'utf8'));
    const now = committedLedgerClock(raw);
    const parsed = parseQuarantineLedger(raw, now);

    expect(isQuarantineLedgerValid(parsed)).toBe(true);

    const isActive = (entry: { expiresAt: string }) =>
      Date.parse(entry.expiresAt) >= now.getTime();
    // Count entries dynamically so the test tolerates additions/removals in
    // tests/quarantine.json — only the structural guarantees matter here.
    const expectedUnitCount = parsed.ledger.entries.filter(
      entry => entry.kind === 'unit' && isActive(entry)
    ).length;
    const expectedE2eCount = parsed.ledger.entries.filter(
      entry => entry.kind === 'e2e' && isActive(entry)
    ).length;

    expect(parsed.unitPaths).toHaveLength(expectedUnitCount);
    expect(parsed.e2ePaths).toHaveLength(expectedE2eCount);
    expect(parsed.unitIssueUrls).toHaveLength(expectedUnitCount);
    expect(parsed.e2eIssueUrls).toHaveLength(expectedE2eCount);
    for (const [index, entry] of parsed.ledger.entries
      .filter(item => item.kind === 'unit' && isActive(item))
      .entries()) {
      expect(parsed.unitIssueUrls[index]).toBe(entry.fixIssueUrl);
    }
    for (const [index, entry] of parsed.ledger.entries
      .filter(item => item.kind === 'e2e' && isActive(item))
      .entries()) {
      expect(parsed.e2eIssueUrls[index]).toBe(entry.fixIssueUrl);
    }
    expect(parsed.summary.withinRetryBudget).toBe(true);
  });

  it('has no expired quarantine entries (expired entries are inert, so fix or remove them)', () => {
    const ledgerPath = resolve(process.cwd(), 'tests/quarantine.json');
    const raw = JSON.parse(readFileSync(ledgerPath, 'utf8'));
    const now = committedLedgerClock(raw);
    const parsed = parseQuarantineLedger(raw, now);
    const expired = parsed.ledger.entries
      .filter(entry => Date.parse(entry.expiresAt) < now.getTime())
      .map(entry => `${entry.id} (expired ${entry.expiresAt})`);

    expect(expired).toEqual([]);
  });

  it('flags missing required entry metadata', () => {
    const parsed = parseQuarantineLedger(
      {
        schemaVersion: 1,
        retryBudget: {
          unitDefaultRetries: 1,
          quarantineUnitRetries: 2,
          e2eDefaultRetries: 0,
          quarantineE2eRetries: 2,
          maxRetryAttemptsPerCiRun: 10,
          unitShardCount: 6,
        },
        entries: [
          {
            id: 'broken-entry',
            kind: 'unit',
            path: 'tests/foo.test.ts',
            owner: '',
            firstSeenAt: '2026-02-01',
            reproductionCommand: 'pnpm test',
            fixIssueUrl: 'https://linear.app/jovie/issue/JOV-1',
            expiresAt: '2026-12-31',
          },
        ],
      },
      FIXTURE_NOW
    );

    expect(isQuarantineLedgerValid(parsed)).toBe(false);
    expect(parsed.issues.some(issue => issue.path.includes('owner'))).toBe(
      true
    );
  });

  it('enforces retry budget caps', () => {
    const parsed = parseQuarantineLedger(
      {
        schemaVersion: 1,
        retryBudget: {
          unitDefaultRetries: 1,
          quarantineUnitRetries: 5,
          e2eDefaultRetries: 0,
          quarantineE2eRetries: 5,
          maxRetryAttemptsPerCiRun: 10,
          unitShardCount: 6,
        },
        entries: Array.from({ length: 4 }, (_, index) => ({
          id: `unit-${index}`,
          kind: 'unit',
          path: `tests/foo-${index}.test.ts`,
          owner: 'platform',
          firstSeenAt: '2026-02-01',
          reproductionCommand: 'pnpm test',
          fixIssueUrl: 'https://linear.app/jovie/issue/JOV-1',
          expiresAt: '2026-12-31',
        })),
      },
      FIXTURE_NOW
    );

    expect(parsed.summary.withinRetryBudget).toBe(false);
    expect(
      parsed.issues.some(issue =>
        issue.path.includes('maxRetryAttemptsPerCiRun')
      )
    ).toBe(true);
  });

  it('does not exclude tests whose quarantine has expired (deliberate red)', () => {
    const entry = (id: string, kind: 'unit' | 'e2e', expiresAt: string) => ({
      id,
      kind,
      path: `tests/${id}.test.ts`,
      owner: 'platform',
      firstSeenAt: '2026-02-01',
      reproductionCommand: 'pnpm test',
      fixIssueUrl: 'https://linear.app/jovie/issue/JOV-1',
      expiresAt,
    });
    const parsed = parseQuarantineLedger(
      {
        schemaVersion: 1,
        retryBudget: {
          unitDefaultRetries: 1,
          quarantineUnitRetries: 2,
          e2eDefaultRetries: 0,
          quarantineE2eRetries: 2,
          maxRetryAttemptsPerCiRun: 160,
          unitShardCount: 14,
        },
        entries: [
          entry('expired-unit', 'unit', '2026-09-30'),
          entry('expired-e2e', 'e2e', '2026-09-30'),
          entry('active-unit', 'unit', '2099-01-01'),
        ],
      },
      new Date('2026-10-21T00:00:00.000Z')
    );
    expect(parsed.unitPaths).toEqual(['tests/active-unit.test.ts']);
    expect(parsed.e2ePaths).toEqual([]);
  });

  it('summarizes active vs expired entries', () => {
    const summary = buildQuarantineLedgerSummary({
      entries: [
        {
          id: 'active',
          kind: 'unit',
          path: 'tests/active.test.ts',
          owner: 'platform',
          firstSeenAt: '2026-02-01',
          reproductionCommand: 'pnpm test',
          fixIssueUrl: 'https://linear.app/jovie/issue/JOV-1',
          expiresAt: '2099-01-01',
        },
        {
          id: 'expired',
          kind: 'e2e',
          path: 'apps/web/tests/e2e/expired.spec.ts',
          owner: 'platform',
          firstSeenAt: '2026-02-01',
          reproductionCommand: 'pnpm playwright test',
          fixIssueUrl: 'https://linear.app/jovie/issue/JOV-2',
          expiresAt: '2020-01-01',
        },
      ],
      retryBudget: {
        unitDefaultRetries: 1,
        quarantineUnitRetries: 2,
        e2eDefaultRetries: 0,
        quarantineE2eRetries: 2,
        maxRetryAttemptsPerCiRun: 120,
        unitShardCount: 6,
      },
      now: new Date('2026-06-13T00:00:00.000Z'),
    });

    expect(summary.activeCount).toBe(1);
    expect(summary.expiredCount).toBe(1);
    expect(summary.unitCount).toBe(1);
    expect(summary.e2eCount).toBe(0);
  });

  it('formats a validation report', () => {
    const parsed = parseQuarantineLedger({ entries: [] });
    expect(formatQuarantineValidationReport(parsed)).toContain(
      'Quarantine ledger is valid'
    );
  });

  it('reports 24h SLA violations for expired ledger entries (JOV-18684)', () => {
    const now = new Date('2027-01-02T12:00:00.000Z');
    const violations = expiredQuarantineViolations(
      [
        {
          path: 'apps/web/tests/e2e/example.spec.ts',
          expiresAt: '2027-01-01',
          fixIssueUrl: 'https://linear.app/jovie/issue/JOV-18684',
        },
      ],
      now
    );
    expect(violations).toEqual([
      'apps/web/tests/e2e/example.spec.ts (expired 2027-01-01; fix or remove — https://linear.app/jovie/issue/JOV-18684)',
    ]);
    expect(formatQuarantineSlaFailureMessage(violations)).toContain(
      'Quarantine 24h SLA violated'
    );
    expect(
      expiredQuarantineViolations(
        [
          {
            path: 'apps/web/tests/unit/fresh.test.ts',
            expiresAt: '2027-01-03',
            fixIssueUrl: 'https://linear.app/jovie/issue/JOV-1',
          },
        ],
        now
      )
    ).toEqual([]);
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

const RELAY_README = 'infra/workers-ai-relay/README.md';
const POLICY_URL = 'https://www.cloudflare.com/forstartups/';
const POLICY_CUTOFF = '2026-12-01';

// Every file that tells a reader who pays for Workers AI. The Startup Program
// stopped covering Workers AI on 2026-12-01 and never covered AI Gateway
// (https://www.cloudflare.com/forstartups/, read 2026-12-10), so a claim here
// that credits still pay for it sends model spend onto the card unnoticed.
const WORKERS_AI_BILLING_FILES = [
  RELAY_README,
  'infra/workers-ai-relay/src/index.ts',
  'docs/env.md',
  'apps/web/lib/ai/workers-ai.ts',
  'apps/web/tests/eval/helpfulness/workers-ai.ts',
  'scripts/ai-routing-check.mjs',
] as const;

const WORKERS_AI = /workers\s*ai/i;
const CREDITS = /credits?/i;
const COVERAGE_VERB =
  /(paid from|paid by|runs? on|covered by|funded (by|from)|billed against|draws? on)/i;
const NEGATION = /\b(not|never|no longer|stopped|excludes?|excluded|ended)\b/i;

function staleCreditClaimLines(source: string): string[] {
  return source
    .split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(
      ({ line }) =>
        WORKERS_AI.test(line) &&
        CREDITS.test(line) &&
        COVERAGE_VERB.test(line) &&
        !NEGATION.test(line)
    )
    .map(({ line, number }) => `${number}: ${line.trim()}`);
}

function read(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

describe('Workers AI credit-coverage claims', () => {
  it.each(WORKERS_AI_BILLING_FILES)(
    '%s does not claim credits still pay for Workers AI',
    file => {
      expect(staleCreditClaimLines(read(file))).toEqual([]);
    }
  );

  it('states the current billing policy where the relay is documented', () => {
    for (const file of [RELAY_README, 'docs/env.md'] as const) {
      const source = read(file);
      expect(source).toContain(POLICY_URL);
      expect(source).toContain(POLICY_CUTOFF);
      expect(source).toContain('not covered by');
    }
  });
});

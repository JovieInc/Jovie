// @queue-drift-baseline {"baseline":"apps/web/tests/node-environment-dom-free-off-node-baseline.json","semantic":"shrink-only","id":"node-environment-dom-free-off-node","check":"pnpm --filter @jovie/web exec vitest run --config vitest.config.ci-contracts.mts tests/unit/ci/node-environment-dom-free-admission.test.ts","tighten":"TIGHTEN_BASELINES=1 pnpm --filter @jovie/web exec vitest run --config vitest.config.ci-contracts.mts tests/unit/ci/node-environment-dom-free-admission.test.ts"}
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { domFreeTestFilesNotInNodeList } from '../../node-environment-dom-scan';

const testDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(testDir, '..', '..', '..');
const listPath = resolve(webRoot, 'tests/node-environment-files.json');
const baselinePath = resolve(
  webRoot,
  'tests/node-environment-dom-free-off-node-baseline.json'
);

const nodeEntries: string[] = JSON.parse(readFileSync(listPath, 'utf8'));
const baseline: string[] = JSON.parse(readFileSync(baselinePath, 'utf8'));

describe('DOM-free *.test.ts admission (shrink-only baseline)', () => {
  // Reuse a successful admission scan only for the next read-only check.
  // A filtered run, retry or baseline write must still scan for itself.
  let admitted: readonly string[] | undefined;

  it('keeps a sorted baseline of DOM-free files still on jsdom', () => {
    expect(baseline).toEqual([...baseline].sort());
    expect(new Set(baseline).size).toBe(baseline.length);
  });

  it('does not add new DOM-free apps/web *.test.ts files without routing them to node', () => {
    const offenders = domFreeTestFilesNotInNodeList(webRoot, nodeEntries);
    const baselineSet = new Set(baseline);
    const unexpected = offenders.filter(path => !baselineSet.has(path));
    expect(unexpected, unexpected.join('\n')).toEqual([]);
    if (process.env.TIGHTEN_BASELINES !== '1') {
      admitted = Object.freeze(offenders);
    }
  });

  it('shrinks the baseline when DOM-free files move to the node project', () => {
    const offenders =
      admitted ?? domFreeTestFilesNotInNodeList(webRoot, nodeEntries);
    admitted = undefined;
    if (process.env.TIGHTEN_BASELINES === '1') {
      writeFileSync(baselinePath, `${JSON.stringify(offenders, null, 2)}\n`);
      return;
    }
    expect(offenders.length).toBeLessThanOrEqual(baseline.length);
    const offenderSet = new Set(offenders);
    const staleBaseline = baseline.filter(path => !offenderSet.has(path));
    expect(staleBaseline).toEqual([]);
  });
});

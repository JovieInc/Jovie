import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * CI workflow contract tests under tests/unit/ci run in the ci-fast structural
 * lane via webCiContractTestsCommand. Only entries here may also run in the 14
 * web unit shards (merge-queue parity exceptions).
 */
export const UNIT_SHARD_ONLY_CI_UNIT_TESTS = Object.freeze([
  'tests/unit/ci/playwright-artifact-secrets.test.ts',
]);

const CI_UNIT_GLOB = /^tests\/unit\/ci\/[^/]+\.test\.(?:ts|tsx)$/u;

/**
 * @param {string} [webRoot] defaults to apps/web from repo root cwd
 * @returns {string[]} paths relative to apps/web, sorted
 */
export function listWebUnitShardStructuralCiExcludes(webRoot) {
  const root =
    webRoot ??
    (existsSync('apps/web/package.json') ? 'apps/web' : join(process.cwd()));
  const allow = new Set(UNIT_SHARD_ONLY_CI_UNIT_TESTS);
  const files = execFileSync('git', ['ls-files', '--', 'tests/unit/ci'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .map(line => line.trim())
    .filter(line => CI_UNIT_GLOB.test(line) && !allow.has(line));
  return files.sort();
}

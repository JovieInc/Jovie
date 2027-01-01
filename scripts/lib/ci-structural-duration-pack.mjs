/**
 * Hosted remaining-shard walls from merge-group run 53037838930, plus the
 * later 3-way node split. Equal estimates keep the old round-robin order.
 */
const VITEST_FILE_DURATION_MS = Object.freeze({
  'lib/__tests__/unstack-merged-parent.test.mjs': 61463,
  'lib/__tests__/mutation-diff.test.mjs': 45813,
  'lib/__tests__/postdeploy-probes-workflow.test.mjs': 33569,
  'lib/__tests__/auto-ready-green-drafts.test.mjs': 26394,
  'lib/__tests__/auto-ready-source-checks.contract.test.mjs': 26000,
  'lib/__tests__/rendering-reachability.test.mjs': 24925,
  'lib/__tests__/ci-typecheck-overlap.test.mjs': 22435,
  'lib/__tests__/changelog-source-guard.test.mjs': 18618,
  'lib/__tests__/component-certificate.test.mjs': 15290,
  'lib/__tests__/component-rendered-evaluator.test.mjs': 14706,
  'lib/__tests__/ci-unit-selection.test.mjs': 12987,
  'lib/__tests__/ci-fast-lanes.test.mjs': 51900,
});

export function estimateStructuralCommandMs(command) {
  const text = String(command ?? '');
  if (
    text.startsWith('node --test ') &&
    !text.includes('--experimental-test-coverage')
  ) {
    const files = text.slice('node --test '.length).split(' ').filter(Boolean);
    return Math.max(1500, files.length * 630);
  }
  if (text.includes('vitest') && text.includes('--root scripts')) {
    const files = [
      ...text.matchAll(/(?:^| )((?:lib|scripts)\/\S+\.test\.mjs)/gu),
    ].map(match => match[1].replace(/^scripts\//u, ''));
    if (files.length === 0) return 20000;
    return files.reduce(
      (sum, file) => sum + (VITEST_FILE_DURATION_MS[file] ?? 1500),
      0
    );
  }
  if (
    text.includes('--experimental-test-coverage') ||
    text.includes('--coverage')
  )
    return 8000;
  if (text.includes('vitest')) return 15000;
  if (text.includes('pytest') || text.includes('coverage run')) return 10000;
  return 1500;
}

export function estimateVitestFileMs(file) {
  const key = String(file).replace(/^scripts\//u, '');
  return VITEST_FILE_DURATION_MS[key] ?? 1500;
}

export function packByDuration(items, total, durationOf) {
  const loads = Array.from({ length: total }, () => 0);
  const assigned = Array.from({ length: total }, () => []);
  const ranked = items
    .map((item, position) => ({
      item,
      position,
      ms: durationOf(item),
    }))
    .sort((a, b) => b.ms - a.ms || a.position - b.position);
  for (const entry of ranked) {
    let best = 0;
    for (let shard = 1; shard < total; shard += 1) {
      if (loads[shard] < loads[best]) best = shard;
    }
    loads[best] += entry.ms;
    assigned[best].push(entry);
  }
  return assigned.map(shard =>
    shard.sort((a, b) => a.position - b.position).map(entry => entry.item)
  );
}

import assert from 'node:assert/strict';

export const DESKTOP_BUNDLE_BUDGET = 'Check desktop bundle budget';

/** Strip the pull-request publication so the classifier step still matches base. */
export function normalizeDesktopBundleSelection(step) {
  if (
    step?.name !== 'Classify product lanes with the trusted base classifier' ||
    step.id !== 'product-lanes'
  )
    return step;
  const run = String(step.run ?? '');
  assert.match(run, /--github-output "\$lane_dir\/github-output\.txt"/);
  assert.match(run, /grep -q '\^run_macos=' "\$lane_dir\/github-output\.txt"/);
  const restored = run
    .replace(
      '"$lane_dir/receipt.json" \\\n  --github-output "$lane_dir/github-output.txt"',
      '"$lane_dir/receipt.json"'
    )
    .replace(
      '\n# A missing run_macos bit must not read as "do not check the bundle".\ngrep -q \'^run_macos=\' "$lane_dir/github-output.txt"\nif [[ -n "${GITHUB_OUTPUT:-}" ]]; then\n  cat "$lane_dir/github-output.txt" >> "$GITHUB_OUTPUT"\nfi',
      ''
    );
  assert.doesNotMatch(restored, /github-output|run_macos/);
  const { id: _id, ...rest } = step;
  return { ...rest, run: restored };
}

/** @param {{ steps?: Array<{ name?: string, if?: string, run?: string, 'continue-on-error'?: boolean }> }} job */
export function assertDesktopBundleBudget(job) {
  const step = job?.steps?.find(item => item.name === DESKTOP_BUNDLE_BUDGET);
  assert.equal(
    step?.if,
    "matrix.lane == 'types' && steps.product-lanes.outputs.run_macos == 'true'"
  );
  assert.equal(step?.run, 'pnpm --filter @jovie/desktop run test:bundle-size');
  assert.notEqual(step?.['continue-on-error'], true);
}

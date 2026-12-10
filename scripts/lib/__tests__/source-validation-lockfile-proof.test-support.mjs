import assert from 'node:assert/strict';

export function withLockfileSourceProof(baselineSteps) {
  const contractIndex = baselineSteps.findIndex(
    step => step.name === 'Run deterministic source contract'
  );
  assert.ok(contractIndex >= 0);
  const contract = baselineSteps[contractIndex];
  const sourceMarker =
    'Lockfile source proof ${{ steps.deterministic-contract.outputs.lockfile_key }}';
  if (!baselineSteps.some(step => step.name === sourceMarker)) {
    baselineSteps.splice(
      contractIndex,
      1,
      {
        ...contract,
        id: 'deterministic-contract',
        run: contract.run.replace(
          'node scripts/lockfile-specifier-preflight.mjs\n',
          'node scripts/lockfile-specifier-preflight.mjs --github-proof\n'
        ),
      },
      {
        name: sourceMarker,
        if: "matrix.lane == 'types' && steps.deterministic-contract.outcome == 'success' && steps.deterministic-contract.outputs.lockfile_key != ''",
        env: {
          LOCKFILE_KEY:
            '${{ steps.deterministic-contract.outputs.lockfile_key }}',
        },
        run: '[[ "$LOCKFILE_KEY" =~ ^[0-9a-f]{64}$ ]]',
      }
    );
  }
}

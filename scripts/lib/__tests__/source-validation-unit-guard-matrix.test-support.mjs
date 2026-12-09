import assert from 'node:assert/strict';
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */

/**
 * Collapse legacy role×shard matrices into explicit include rows for comparisons.
 * @param {NonNullable<Workflow['jobs']['unit']>} unit
 */
export function expandUnitGuardCartesianMatrix(unit) {
  const matrix = unit.strategy?.matrix;
  if (!matrix?.role || !matrix.shard || !Array.isArray(matrix.role)) return;
  const parityInclude = (matrix.include ?? []).filter(
    row => row.role === 'parity'
  );
  const guardInclude = matrix.role.flatMap(role =>
    matrix.shard.map(shard => ({ role, shard }))
  );
  unit.strategy = {
    'fail-fast': unit.strategy['fail-fast'],
    matrix: {
      include: [...guardInclude, ...parityInclude],
    },
  };
}

/**
 * @param {Workflow} workflow
 * @param {boolean} unitUsesSplitSourceLanes
 */
export function normalizeUnitReuseGuardProof(
  workflow,
  unitUsesSplitSourceLanes
) {
  const reused = new Set();
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps ?? []) {
      if (step.id !== 'reuse' || reused.has(step)) continue;
      reused.add(step);
      assert.equal(
        step.env.REQUIRE_LIVE_BASE,
        "${{ github.job == 'unit' && matrix.role == 'guard-unit' }}"
      );
      step.env.REQUIRE_LIVE_BASE =
        "${{ github.job == 'unit' && contains(toJSON(matrix), '\"4/4\"') }}";
      const proof = unitUsesSplitSourceLanes
        ? String.raw`[.jobs[] | select(.name | test("^Affected Source Contracts \\([1-8]/8\\)$"))] as $guards
      | ($guards | length == 8)
      and ([$guards[].name] | unique | length == 8)
      and all($guards[]; .conclusion == "success"
        and ([.steps[]? | select(.name == $marker and .conclusion == "success")] | length == 1))`
        : String.raw`[.jobs[] | select(.name | test("^Affected Unit Tests \\([1-8]/8\\)$"))] as $guards
      | ($guards | length == 8)
      and ([$guards[].name] | unique | length == 8)
      and all($guards[]; .conclusion == "success"
        and ([.steps[]? | select(.name == $marker and .conclusion == "success")] | length == 1))`;
      assert.ok(
        step.run.includes(proof),
        'every distinct guard shard must prove the same base'
      );
      step.run = step.run.replace(
        proof,
        String.raw`([.jobs[] | select(.name == "Affected Unit Tests (4/4)" and .conclusion == "success"
        and ([.steps[]? | select(.name == $marker and .conclusion == "success")] | length == 1))]
        | length == 1)`
      );
    }
  }
}

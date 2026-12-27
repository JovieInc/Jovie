import assert from 'node:assert/strict';

/** @param {string} workflow @param {string} id */
function jobBody(workflow, id) {
  const body = workflow.match(
    new RegExp(`(?:^|\\n)  ${id}:\\n([\\s\\S]*?)(?=\\n  [\\w-]+:|$)`, 'u')
  )?.[1];
  assert.ok(body, `required ${id} job is missing`);
  return body;
}

/** @param {string} job @param {string} name */
function stepBody(job, name) {
  const start = `      - name: ${name}\n`;
  assert.equal(job.split(start).length, 2, `${name} must run exactly once`);
  const rest = job.slice(job.indexOf(start));
  const next = rest.indexOf('\n      - ', start.length);
  return next < 0 ? rest : rest.slice(0, next);
}

/** The instruction gate must remain mandatory on the control matrix lane.
 * @param {string} workflow
 */
export function assertSourceInstructionWorkflow(workflow) {
  assert.match(workflow, /^  pull_request:/mu);
  const job = jobBody(workflow, 'deterministic');
  assert.doesNotMatch(job, /^    continue-on-error:/mu);
  assert.deepEqual(job.match(/^    if:.*$/gmu), [
    "    if: needs.source-base.outputs.verdict != 'success' && needs.source-base.outputs.verdict != 'failure'",
  ]);
  const lanes = job
    .match(/^        lane: \[([^\]\n]+)\]$/mu)?.[1]
    .split(',')
    .map(lane => lane.trim());
  assert.equal(lanes?.filter(lane => lane === 'control-contracts').length, 1);
  assert.doesNotMatch(job, /^        (?:exclude|include):/mu);
  const step = stepBody(job, 'Evaluate repository instruction contracts');
  assert.deepEqual(step.match(/^        if:.*$/gmu), [
    "        if: matrix.lane == 'control-contracts'",
  ]);
  assert.match(
    step,
    /EXPECTED_HEAD: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/u
  );
  assert.match(step, /test "\$\(git rev-parse HEAD\)" = "\$EXPECTED_HEAD"/u);
  assert.match(
    step,
    /node --run agent-context:check\n\s+node --run agent-context:test/u
  );
  for (const forbidden of [
    'continue-on-error',
    'sparse-checkout',
    'pnpm install',
    'git diff --quiet',
  ])
    assert.ok(
      !step.includes(forbidden),
      `${forbidden} cannot bypass the instruction gate`
    );

  const ready = jobBody(workflow, 'ready');
  const needs = ready
    .match(/^    needs: \[([^\]\n]+)\]$/mu)?.[1]
    .split(',')
    .map(id => id.trim());
  assert.ok(needs?.includes('deterministic'));
  const gate = stepBody(ready, 'Require every source proof');
  assert.doesNotMatch(gate, /^        (?:if|continue-on-error):/mu);
  assert.ok(gate.includes("RESULTS: ${{ join(needs.*.result, ',') }}"));
  assert.ok(
    gate.includes(`test "$RESULTS" = '${needs.map(() => 'success').join(',')}'`)
  );
}

/** Mutations that would make this mandatory source gate optional or absent.
 * @type {Array<[string, (source: string) => string]>}
 */
export const SOURCE_INSTRUCTION_WORKFLOW_MUTATIONS = [
  [
    'omit control-contracts lane',
    source => source.replace(', control-contracts,', ','),
  ],
  [
    'exclude control-contracts lane',
    source =>
      source.replace(
        '        lane: [types,',
        '        exclude: [{lane: control-contracts}]\n        lane: [types,'
      ),
  ],
  [
    'condition the entire job',
    source =>
      source.replace('  deterministic:\n', '  deterministic:\n    if: false\n'),
  ],
  [
    'skip reused instruction checks',
    source =>
      source.replace(
        "      - name: Evaluate repository instruction contracts\n        if: matrix.lane == 'control-contracts'",
        "      - name: Evaluate repository instruction contracts\n        if: matrix.lane == 'control-contracts' && steps.reuse.outputs.reuse != 'true'"
      ),
  ],
  [
    'allow instruction failure',
    source =>
      source.replace(
        '      - name: Evaluate repository instruction contracts\n',
        '      - name: Evaluate repository instruction contracts\n        continue-on-error: true\n'
      ),
  ],
  [
    'drop instruction tests',
    source => source.replace('          node --run agent-context:test\n', ''),
  ],
  [
    'omit deterministic aggregate dependency',
    source => source.replace('    needs: [deterministic, ', '    needs: ['),
  ],
  [
    'accept an incomplete aggregate',
    source =>
      source.replace(
        'test "$RESULTS" = \'success,success,success,success,success,success,success,success\'',
        'test "$RESULTS" = \'success,success,success,success,success,success,success\''
      ),
  ],
];

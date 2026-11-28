import assert from 'node:assert/strict';

const ownedSteps = [
  'Prime Figma selector runtime',
  'Setup Figma selector runtime',
  'Select changed homepage sources',
  'Unit tests (export, comparison, adoption guard)',
  'Export canonical frames from Figma',
  'Require canonical references',
  'Build web (consent banner enabled)',
  'Figma Diff',
  'Upload Figma references, captures, and diffs',
];
const sharedSetup = ['Setup Node.js and pnpm', 'Setup Playwright (Chromium)'];
const reuse = "steps.reuse.outputs.reuse != 'true'";
const ui = "steps.scope.outputs.ui == 'true'";
const figma = "steps.figma-scope.outputs.selected == 'true'";

// Compare the original accessibility behavior exactly while allowing the
// scoped Figma comparison to share its existing browser runner.
export function normalizeFigmaBrowserJob(job) {
  if (job.name !== 'Figma Diff') return job;
  const added = job.steps.filter(step => ownedSteps.includes(step.name));
  assert.deepEqual(
    added.map(step => step.name),
    ownedSteps
  );
  const byName = new Map(added.map(step => [step.name, step]));
  for (const name of [
    'Require canonical references',
    'Build web (consent banner enabled)',
    'Figma Diff',
  ]) {
    assert.equal(byName.get(name).if, figma, name);
    assert.equal(byName.get(name)['continue-on-error'], undefined, name);
  }
  assert.match(
    byName.get('Export canonical frames from Figma').if,
    /head\.repo\.full_name == github\.repository/
  );
  assert.match(byName.get('Figma Diff').run, /figma-diff\.mjs --base-url/);
  return {
    ...job,
    name: 'A11y (UI paths)',
    steps: job.steps
      .filter(step => !ownedSteps.includes(step.name))
      .map(step => {
        if (!sharedSetup.includes(step.name)) return step;
        assert.equal(step.if, `${reuse} && (${ui} || ${figma})`);
        return { ...step, if: `${reuse} && ${ui}` };
      }),
  };
}

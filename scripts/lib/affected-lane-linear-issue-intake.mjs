const PRIMARY_INPUTS = new Set([
  'scripts/lib/linear-issue-intake.mjs',
  'scripts/lib/__tests__/linear-issue-intake.test.mjs',
]);

const SCRIPT_TESTS = ['scripts/lib/__tests__/linear-issue-intake.test.mjs'];

/**
 * @param {readonly string[]} files
 * @param {ReadonlySet<string>} selectorManifest
 * @returns {object | null}
 */
export function buildLinearIssueIntakeAffectedPlan(files, selectorManifest) {
  const lane = new Set([...PRIMARY_INPUTS, ...selectorManifest]);
  const isBounded =
    files.some(file => PRIMARY_INPUTS.has(file)) &&
    files.every(file => lane.has(file));
  if (!isBounded) return null;
  return {
    mode: 'selected',
    relatedFiles: [],
    mandatoryTests: [],
    selectedTests: [],
    rootVitestTests: [],
    pythonTests: [],
    pythonUnittestTests: [],
    scriptVitestTests: SCRIPT_TESTS,
    nodeTests: [],
  };
}

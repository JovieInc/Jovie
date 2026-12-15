import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CI_WORKFLOW = readFileSync(
  resolve(REPO_ROOT, '.github/workflows/ci.yml'),
  'utf8'
);

function getJobBlock(workflow, jobId) {
  const needle = `  ${jobId}:`;
  const start = workflow.indexOf(needle);
  if (start < 0) throw new Error(`missing job ${jobId}`);
  const rest = workflow.slice(start + needle.length);
  const next = rest.search(/\n  [a-z][a-z0-9-]+:\n/);
  return workflow.slice(
    start,
    start + needle.length + (next < 0 ? rest.length : next)
  );
}

describe('merge-group Lighthouse dashboard (JOV-17045)', () => {
  it('keeps Lighthouse (dashboard gate) off merge_group so runs end at PR Ready', () => {
    const dashboard = getJobBlock(CI_WORKFLOW, 'ci-lighthouse-dashboard-pr');
    const advisory = getJobBlock(
      CI_WORKFLOW,
      'lighthouse-dashboard-main-advisory'
    );
    expect(dashboard).not.toContain("github.event_name == 'merge_group'");
    expect(dashboard).toContain(
      "github.event_name == 'push' &&\n          github.ref == 'refs/heads/main'"
    );
    expect(advisory).toContain('ci-lighthouse-dashboard-pr');
    expect(advisory).toContain(
      'fingerprint: merge-queue-advisory-lighthouse-dashboard'
    );
    expect(advisory).toContain(
      "needs.ci-lighthouse-dashboard-pr.result != 'skipped'"
    );
    expect(advisory).toContain('runs-on: ubuntu-24.04');
    expect(CI_WORKFLOW).not.toContain(
      'fingerprint: merge-queue-advisory-lighthouse-dashboard\n          detail: "Lighthouse (dashboard gate) failed in the merge queue'
    );
  });
});

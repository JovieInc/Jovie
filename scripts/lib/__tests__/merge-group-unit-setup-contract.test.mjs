import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCiWorkflowShellSource } from './ci-workflow-shell-source.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CI_WORKFLOW = readCiWorkflowShellSource(
  resolve(REPO_ROOT, '.github/workflows/ci.yml')
);

function getJobBlock(workflow, jobKey) {
  const lines = workflow.split('\n');
  const start = lines.findIndex(line => line === `  ${jobKey}:`);
  expect(start, `Missing workflow job: ${jobKey}`).toBeGreaterThanOrEqual(0);
  const block = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (index > start && /^  [a-zA-Z0-9_-]+:/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

function getStepBlock(jobBlock, stepName) {
  const lines = jobBlock.split('\n');
  const stepStart = lines.findIndex(
    line => line === `      - name: ${stepName}`
  );
  expect(
    stepStart,
    `Missing workflow step: ${stepName}`
  ).toBeGreaterThanOrEqual(0);
  const stepEnd = lines.findIndex(
    (line, index) => index > stepStart && /^      - /.test(line)
  );
  return lines
    .slice(stepStart, stepEnd === -1 ? lines.length : stepEnd)
    .join('\n');
}

describe('merge-group unit shard setup', () => {
  it('resets checkout headers before adding the single SCM fetch header', () => {
    const fetch = getStepBlock(
      getJobBlock(CI_WORKFLOW, 'ci-unit-tests'),
      'Fetch merge-group turbo SCM base'
    );
    expect(fetch).toContain(
      '-c http.https://github.com/.extraheader= -c "http.https://github.com/.extraheader=$AUTH_HEADER"'
    );
  });

  it('keeps shallow checkout without Playwright warm or browser download', () => {
    const units = getJobBlock(CI_WORKFLOW, 'ci-unit-tests');
    expect(units).toContain(
      "fetch-depth: ${{ (github.event_name == 'merge_group' || matrix.shard == 'packages/ui') && 1 || 0 }}"
    );
    expect(units).not.toMatch(
      /fetch-depth: \$\{\{ matrix\.shard == 'packages\/ui' && 1 \|\| 0 \}\}/
    );
    expect(units).toContain('- name: Fetch merge-group turbo SCM base');
    const mergeGroupFetch = getStepBlock(
      units,
      'Fetch merge-group turbo SCM base'
    );
    expect(mergeGroupFetch).toContain(
      'MERGE_GROUP_BASE: ${{ github.event.merge_group.base_sha }}'
    );
    expect(mergeGroupFetch).toContain(
      'git cat-file -e "${MERGE_GROUP_BASE}^{commit}"'
    );
    const playwright = getStepBlock(units, 'Setup Playwright warm path');
    expect(playwright).toContain("matrix.shard != 'packages/ui'");
    expect(playwright).toContain("github.event_name != 'merge_group'");
    const setup = getStepBlock(units, 'Setup Node.js and pnpm');
    expect(setup).toContain(
      "skip_browser_download: ${{ github.event_name == 'merge_group' && 'true' || 'false' }}"
    );
    expect(setup).toContain(
      "prefer_prepared_workspace: ${{ github.event_name == 'merge_group' && 'true' || 'false' }}"
    );
  });
});

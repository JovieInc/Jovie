// ci-lane: script-contract-vitest group=remediation-description
import { describe, expect, it } from 'vitest';

import { describeRemediation } from '../remediation-signal.mjs';

const input = {
  fingerprint: 'workflow-automation-liveness',
  source: '.github/workflows/production-controller-health.yml',
  runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
  detail: 'red',
};

describe('describeRemediation', () => {
  it('asks the lane for a self-repair proven by an induced-failure test', () => {
    const body = describeRemediation(input);
    expect(body).toMatch(/automatic check plus repair/);
    expect(body).toMatch(/test induces this failure/);
  });

  it('keeps the lines the resolver parses ahead of Done means', () => {
    const lines = describeRemediation(input).split('\n');
    expect(lines[0]).toBe(`Source-workflow: ${input.source}`);
    const label = lines.findIndex(line => line.startsWith('Label: '));
    expect(label).toBeGreaterThan(0);
    expect(lines.indexOf('## Done means')).toBeGreaterThan(label);
  });

  it('leaves the body before Done means as it was', () => {
    expect(describeRemediation(input)).toMatch(
      new RegExp(
        `^Source-workflow: ${input.source.replaceAll('.', '\\.')}\n\n## Evidence\nred\n\n## Run\n${input.runUrl.replaceAll('.', '\\.')}\n\nLabel: remediation:workflow-automation-liveness\n\n## Done means\n`
      )
    );
  });
});

import { describe, expect, it } from 'vitest';

import { describeRemediation } from '../remediation-description.mjs';
import { describeRemediation as reexported } from '../remediation-signal.mjs';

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

  it('is the same function remediation intake uses', () => {
    expect(reexported).toBe(describeRemediation);
  });
});

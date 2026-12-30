import { describe, expect, it } from 'vitest';

import { describeRemediation } from '../remediation-signal.mjs';

const input = {
  fingerprint: 'workflow-automation-liveness',
  source: '.github/workflows/production-controller-health.yml',
  runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
  detail: 'red',
  now: '2026-12-30T19:00:00.000Z',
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

  it('leaves the resolver lines ahead of the factory failure contract', () => {
    expect(describeRemediation(input)).toMatch(
      new RegExp(
        `^Source-workflow: ${input.source.replaceAll('.', '\\.')}\n\n## Evidence\nred\n\n## Run\n${input.runUrl.replaceAll('.', '\\.')}\n\nLabel: remediation:workflow-automation-liveness\n\n## Factory failure\n<!-- jovie.factory-failure/v1 -->\n`
      )
    );
    const lines = describeRemediation(input).split('\n');
    expect(lines.indexOf('## Factory failure')).toBeGreaterThan(
      lines.findIndex(line => line.startsWith('Label: '))
    );
    expect(lines.indexOf('## Done means')).toBeGreaterThan(
      lines.indexOf('## Factory failure')
    );
  });
});

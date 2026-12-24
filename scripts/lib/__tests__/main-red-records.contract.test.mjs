import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countHeadIncidents,
  incidentTag,
  writeIncident,
} from '../main-red-records.mjs';
import { stubLinear } from './helpers/linear-fake.mjs';

const LANES = join(import.meta.dirname, '../../lanes');
/** What Backlog admission says about a filed issue, from the lane code itself. */
const skipReason = issue =>
  JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        'import json, sys; sys.path.insert(0, sys.argv[1]); import binding_refill as b; print(json.dumps(b.skip_reason(json.load(sys.stdin), set(), frozenset())))',
        LANES,
      ],
      {
        encoding: 'utf8',
        input: JSON.stringify({
          identifier: issue.identifier,
          state: 'Backlog',
          labelsComplete: true,
          labels: issue.labelIds,
          description: issue.description,
        }),
      }
    )
  );

let linear;
let error;
let exitCode;
beforeEach(() => {
  linear = stubLinear();
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  exitCode = process.exitCode;
});
afterEach(() => {
  process.exitCode = exitCode;
  error.mockRestore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Main Red Eject incidents in Linear (JOV-16268)', () => {
  it('keeps one open issue per key and opens a new one after a close', async () => {
    const write = body =>
      writeIncident({ key: 'ejector-failed', title: 'Ejector failing', body });
    expect(await write('first')).toBe('JOV-9001');
    expect(await write('second')).toBe('JOV-9001');
    expect(linear.issues).toHaveLength(1);
    expect(linear.issues[0].comments).toEqual(['second']);
    linear.close(linear.issues[0]);
    expect(await write('third')).toBe('JOV-9002');
  });

  it('hashes check keys, so similar checks never share an issue', () => {
    const tag = incidentTag('check:CI / Tests (1)');
    expect(tag).toMatch(/^check:[0-9a-f]{20}$/);
    expect(tag).not.toBe(incidentTag('check:CI / Tests (2)'));
    expect(incidentTag('unmergeable:29455')).toBe('unmergeable:29455');
  });

  it('is never admitted as lane work, even when its text reads like a spec', async () => {
    await writeIncident({
      key: 'check:Ruleset Verify',
      title: 'main-red: Ruleset Verify',
      body: `Main is red on \`Ruleset Verify\`. ${'Evidence. '.repeat(30)}`,
    });
    const [issue] = linear.issues;
    expect(skipReason(issue)).toBe('held-by-text');
    expect(
      skipReason({
        ...issue,
        description: issue.description.split('This is')[0],
      })
    ).toBeNull();
  });

  it('counts queue-head incidents for the ejection ledger, open or closed', async () => {
    const write = (key, title) => writeIncident({ key, title, body: 'x' });
    await write('unmergeable:1', 'queue head #1 UNMERGEABLE 6 min');
    await write('ejector-failed', 'Ejector failing');
    linear.close(linear.issues[1]);
    linear.add({ title: 'queue head #2 mentioned by a person' });
    expect(await countHeadIncidents('2026-12-24T00:00:00Z')).toBe(1);
    expect(await countHeadIncidents('2026-12-25T00:00:00Z')).toBe(0);
    linear.down = true;
    await expect(countHeadIncidents('2026-12-24T00:00:00Z')).rejects.toThrow(
      'linear_incident_count_500'
    );
  });
});

describe('when a lost record fails the run', () => {
  const red = {
    mode: 'apply',
    check: null,
    at: '2026-12-24T12:00:00Z',
    decision: { action: 'remediate', reason: 'unattributed-red' },
    trigger: { groups: [906, 905] },
    unattributed: { prs: [11, 12] },
  };
  // Answers 500 to the requests `broken` picks by their body.
  const breakLinear = broken => {
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url, init) =>
      broken(String(init.body))
        ? new Response('down', { status: 500 })
        : real(url, init)
    );
  };
  // A fresh module per case: the run-level record count lives in the driver.
  const run = async () => {
    vi.resetModules();
    process.exitCode = undefined;
    const driver = await import('../../main-red-eject.mjs');
    return driver.apply(red);
  };

  it('passes when the incident is lost but the intake is filed', async () => {
    breakLinear(body => body.includes('CreateIncident'));
    const out = await run();
    expect(out.incident).toBeNull();
    expect(out.intake).toMatchObject({ issue: 'JOV-9001', created: true });
    expect(error.mock.calls.join('\n')).toContain(
      '::error::incident-unrecorded: unattributed-red'
    );
    expect(process.exitCode).toBeUndefined();
  });

  it('passes when the intake is lost but the incident is recorded', async () => {
    breakLinear(body => body.includes('CreateDedupedLinearIssue'));
    const out = await run();
    expect(out.incident).toBe('JOV-9001');
    expect(out.intake.error).toBeTruthy();
    expect(error.mock.calls.join('\n')).toContain('remediation intake failed');
    expect(process.exitCode).toBeUndefined();
  });

  it('fails when neither could be recorded', async () => {
    linear.down = true;
    await run();
    expect(process.exitCode).toBe(1);
  });
});

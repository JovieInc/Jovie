import { describe, expect, it } from 'vitest';
import { linearClaimKey, stampLinearKey } from '../lane-claim-key.mjs';
import { parsePrOpenArgv } from '../pr-open-parse.mjs';
import { wipGateWithClaim } from '../pr-wip-gate.mjs';

const decision = (status, body) => () => ({
  status,
  stdout: JSON.stringify(body),
  stderr: '',
});

function gate(a, branch, execute, body = 'Summary') {
  const calls = [];
  const out = [];
  const rows = [];
  const result = wipGateWithClaim(a, branch, ['scripts/x.mjs'], body, {
    execute: (cmd, args, opts) => {
      calls.push(args);
      return execute(cmd, args, opts);
    },
    log: line => out.push(line),
    record: row => rows.push(row),
  });
  return { result, calls, out, rows };
}

describe('Linear claim key at pr-open (JOV-17473)', () => {
  it('takes an explicit key, then the branch, then the title, and never prose', () => {
    expect(linearClaimKey({ explicit: 'jov-9', branch: 'capy/jov-1-x' })).toBe(
      'JOV-9'
    );
    expect(linearClaimKey({ branch: 'capy/jov-17473-claims' })).toBe(
      'JOV-17473'
    );
    expect(
      linearClaimKey({ branch: 'codex/fix', title: 'fix: thing (JOV-42)' })
    ).toBe('JOV-42');
    expect(
      linearClaimKey({ branch: 'codex/utf-8', title: 'UTF-8 names' })
    ).toBe('');
  });

  it('stamps one marker and keeps an existing one', () => {
    const once = stampLinearKey('Body', 'JOV-7');
    expect(once).toBe('Body\n\n<!-- linear-claim-key: JOV-7 -->\n');
    expect(stampLinearKey(once, 'JOV-8')).toBe(once);
    expect(stampLinearKey('Body', '')).toBe('Body');
  });

  it('parses --linear-key', () => {
    expect(parsePrOpenArgv(['open', '--linear-key', 'JOV-5']).linearKey).toBe(
      'JOV-5'
    );
  });

  it('passes the key and base to admission and stamps the publish body', () => {
    const { result, calls } = gate(
      { repo: '.', base: 'main', prTitle: 'fix: claims' },
      'capy/jov-17473-claims',
      decision(0, { allowed: true, producer: 'capy', used: 1, cap: 6 })
    );
    expect(calls[0]).toEqual(
      expect.arrayContaining(['--linear-key', 'JOV-17473', '--base', 'main'])
    );
    expect(result.refused).toBe(false);
    expect(result.publishBody).toContain(
      '<!-- linear-claim-key: JOV-17473 -->'
    );
  });

  it('sends an empty key when none is found so admission can require one', () => {
    const { calls } = gate(
      { repo: '.', base: 'main', prTitle: 'docs: no issue' },
      'claude/thread-x',
      decision(0, { allowed: true })
    );
    const index = calls[0].indexOf('--linear-key');
    expect(calls[0][index + 1]).toBe('');
  });

  it('refuses a duplicate key without deferring and names the holder', () => {
    const { result, out } = gate(
      {
        repo: '.',
        base: 'main',
        wipOverride: 'an override never bypasses a claim',
      },
      'glm/jov-7-again',
      decision(3, {
        allowed: false,
        reason: 'linear-key-conflict',
        linearKey: 'JOV-7',
        landFirst: [10],
      })
    );
    expect(result).toMatchObject({ refused: true, override: false });
    expect(result).not.toHaveProperty('deferred');
    expect(out.join('\n')).toMatch(
      /linear-key-conflict: open PR #10 already holds `JOV-7`/
    );
    expect(out.join('\n')).toMatch(/one open PR per Linear key/);
  });

  it('refuses a missing key without deferring', () => {
    const { result, out } = gate(
      { repo: '.', base: 'main' },
      'claude/thread-x',
      decision(3, { allowed: false, reason: 'linear-key-required' })
    );
    expect(result).toMatchObject({ refused: true });
    expect(result).not.toHaveProperty('deferred');
    expect(out.join('\n')).toMatch(/--linear-key JOV-123/);
  });

  it('defers when the inventory could not verify the key', () => {
    const { result } = gate(
      { repo: '.', base: 'main' },
      'capy/jov-7-x',
      decision(75, { allowed: false, reason: 'linear-key-unverified' })
    );
    expect(result).toMatchObject({ refused: true, deferred: true });
  });
});

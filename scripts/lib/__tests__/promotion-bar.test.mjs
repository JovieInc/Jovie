import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { promotionVerdict, readPreflight } from '../promotion-bar.mjs';

const repository = 'JovieInc/Jovie';
const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const tree = 'c'.repeat(40);
const at = '2026-12-02T21:00:00Z';
const now = Date.parse(at);
const run = {
  id: 123,
  display_title: `preflight ${head}`,
  conclusion: 'success',
  head_branch: 'main',
  head_repository: { full_name: repository },
  updated_at: at,
};
const candidate = { repository, pr: 42, head, base, now };

function mockPreflight({
  runs = [run],
  evidence = { sha: head, tree, rc: 0, at },
} = {}) {
  let directory;
  const gh = vi.fn(args => {
    if (args[0] === 'run') {
      directory = args.at(-1);
      writeFileSync(join(directory, 'evidence.json'), JSON.stringify(evidence));
      return '';
    }
    return JSON.stringify(
      args[1].includes('/git/commits/')
        ? { sha: head, tree: { sha: tree } }
        : { workflow_runs: runs }
    );
  });
  return { gh, directory: () => directory };
}

describe('preflight evidence for promotion shadow', () => {
  it('reuses a fresh hosted receipt bound to the candidate commit and tree', () => {
    const mock = mockPreflight();
    expect(readPreflight({ ...candidate, gh: mock.gh })).toEqual({
      runId: 123,
      tree,
    });
    expect(existsSync(mock.directory())).toBe(false);
  });

  it.each([
    { head_branch: 'candidate' },
    { head_repository: { full_name: 'someone/fork' } },
    { display_title: `preflight ${base}` },
    { conclusion: 'failure' },
    { updated_at: '2026-12-02T20:00:00Z' },
  ])(
    'ignores incomplete or untrusted runs without downloading (%j)',
    change => {
      const { gh } = mockPreflight({ runs: [{ ...run, ...change }] });
      expect(readPreflight({ ...candidate, gh })).toBeNull();
      expect(gh).toHaveBeenCalledTimes(1);
    }
  );

  it.each([
    { sha: base },
    { tree: base },
    { rc: 1 },
    { at: '2026-12-02T21:01:00Z' },
  ])('ignores a mismatched, failed or future receipt (%j)', change => {
    const { gh } = mockPreflight({
      evidence: { sha: head, tree, rc: 0, at, ...change },
    });
    expect(readPreflight({ ...candidate, gh })).toBeNull();
  });
});

describe('promotion-bar/v1', () => {
  it('keeps the cohort estimate unknown even when source preflight succeeds', () => {
    expect(
      promotionVerdict({ ...candidate, read: () => ({ runId: 123, tree }) })
    ).toMatchObject({
      schema: 'promotion-bar/v1',
      mode: 'shadow',
      verdict: 'HOLD',
      repository,
      pr: 42,
      head,
      base,
      threshold: 0.9,
      estimatedFirstPass: null,
      sourcePreflight: { runId: 123, tree },
      reasons: [
        'queue-tree-parity-unmeasured',
        'cohort-reliability-unmeasured',
      ],
    });
  });

  it('records read failures and skips evidence collection for invalid revision identities', () => {
    const read = vi.fn(() => {
      throw new Error('unavailable');
    });
    expect(promotionVerdict({ ...candidate, read }).reasons).toContain(
      'hosted-preflight-read-failed'
    );
    expect(
      promotionVerdict({ ...candidate, base: '', read }).reasons
    ).toContain('missing-revision');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('collects before the live recheck and never uses the receipt to block undraft', () => {
    const shell = readFileSync(
      new URL('../../auto-ready-green-drafts.sh', import.meta.url),
      'utf8'
    );
    const start = shell.indexOf('node "$SCRIPT_DIR/lib/promotion-bar.mjs"');
    const recheck = shell.indexOf('before_mutation="$(read_state', start);
    const log = shell.indexOf('printf \'%s\\n\' "$promotion_shadow"', recheck);
    const ready = shell.slice(log).search(/if ! gh\s+pr\s+ready\s/);
    expect(start).toBeGreaterThan(0);
    expect(recheck).toBeGreaterThan(start);
    expect(log).toBeGreaterThan(recheck);
    expect(ready).toBeGreaterThan(0);
    expect(shell.slice(log, log + ready)).not.toMatch(/return|exit/);
  });
});

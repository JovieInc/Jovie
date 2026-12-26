import { describe, expect, it } from 'vitest';
import {
  isGraphqlRefusal,
  restPlan,
  WRITE_GAP_MS,
  withRestFallback,
} from '../gh-pr-rest.mjs';

const REFUSAL = {
  status: 1,
  stdout: '',
  stderr:
    'HTTP 403: GitHub GraphQL is not available from Claude Code sessions; use the REST API.',
};
const REPO = 'JovieInc/Jovie';
const files = { 'pr-body.md': 'PR body\nRefs JOV-1' };
const io = { readFile: path => files[path], pause: () => {} };

/** A fake CLI: porcelain is refused; REST calls answer from `routes` by method and path. */
function fakeGh(routes) {
  const calls = [];
  const run = (_cwd, args) => {
    calls.push(args);
    if (args[0] !== 'api') return REFUSAL;
    const method = args[1] === '-X' ? args[2] : 'GET';
    const path = args[1] === '-X' ? args[3] : args[1];
    const reply = routes[`${method} ${path}`];
    if (!reply)
      return { status: 1, stdout: '', stderr: `HTTP 404: ${method} ${path}` };
    return { status: 0, stdout: JSON.stringify(reply), stderr: '' };
  };
  return { run, calls };
}

describe('isGraphqlRefusal', () => {
  it('matches only a GraphQL refusal', () => {
    expect(isGraphqlRefusal(REFUSAL)).toBe(true);
    expect(
      isGraphqlRefusal({ status: 0, stdout: '', stderr: REFUSAL.stderr })
    ).toBe(false);
    expect(
      isGraphqlRefusal({
        status: 1,
        stdout: '',
        stderr: 'HTTP 422: Validation Failed',
      })
    ).toBe(false);
    expect(
      isGraphqlRefusal({ status: 75, stdout: '', stderr: 'deferred: quota' })
    ).toBe(false);
  });
});

describe('restPlan', () => {
  it('never translates a direct merge or an unknown flag', () => {
    expect(
      restPlan(['pr', 'merge', '12', '--squash', '--repo', REPO], io)
    ).toBeNull();
    expect(
      restPlan(['pr', 'merge', '12', '--admin', '--squash', '--repo', REPO], io)
    ).toBeNull();
    expect(
      restPlan(
        ['pr', 'merge', '12', '--auto', '--squash', '--admin', '--repo', REPO],
        io
      )
    ).toBeNull();
    expect(
      restPlan(['pr', 'edit', '12', '--repo', REPO, '--base', 'other'], io)
    ).toBeNull();
    expect(
      restPlan(['pr', 'view', '--repo', REPO, '--json', 'number'], io)
    ).toBeNull();
    expect(
      restPlan(
        [
          'pr',
          'view',
          '12',
          '--repo',
          REPO,
          '--json',
          'number,mergeStateStatus',
        ],
        io
      )
    ).toBeNull();
    expect(restPlan(['api', 'graphql', '-f', 'query=x'], io)).toBeNull();
    expect(restPlan(['pr', 'list', '--repo', REPO], io)).toBeNull();
  });

  it('arms and disarms native auto-merge only', () => {
    expect(
      restPlan(['pr', 'merge', '12', '--auto', '--squash', '--repo', REPO], io)
        .steps
    ).toEqual([
      [
        'api',
        '-X',
        'PUT',
        `repos/${REPO}/pulls/12/ccr/auto_merge`,
        '-f',
        'merge_method=squash',
      ],
    ]);
    expect(
      restPlan(['pr', 'merge', '12', '--disable-auto', '--repo', REPO], io)
        .steps
    ).toEqual([
      ['api', '-X', 'DELETE', `repos/${REPO}/pulls/12/ccr/auto_merge`],
    ]);
  });
});

describe('withRestFallback', () => {
  it('leaves a successful or differently failing call alone', () => {
    const ok = {
      status: 0,
      stdout: 'https://github.com/x/y/pull/1\n',
      stderr: '',
    };
    const quota = { status: 75, stdout: '', stderr: 'deferred' };
    for (const result of [ok, quota]) {
      const calls = [];
      const run = withRestFallback(
        (_c, args) => (calls.push(args), result),
        io
      );
      expect(
        run('.', [
          'pr',
          'create',
          '--head',
          'b',
          '--repo',
          REPO,
          '--base',
          'main',
          '--title',
          't',
          '--body-file',
          'pr-body.md',
        ])
      ).toBe(result);
      expect(calls).toHaveLength(1);
    }
  });

  it('keeps the refusal when a call has no REST plan', () => {
    const { run, calls } = fakeGh({});
    expect(
      withRestFallback(run, io)('.', [
        'pr',
        'merge',
        '12',
        '--squash',
        '--repo',
        REPO,
      ])
    ).toBe(REFUSAL);
    expect(calls).toHaveLength(1);
  });

  it('creates over REST, adds labels, and prints the PR link', () => {
    const { run, calls } = fakeGh({
      [`POST repos/${REPO}/pulls`]: {
        number: 42,
        html_url: 'https://github.com/JovieInc/Jovie/pull/42',
      },
      [`POST repos/${REPO}/issues/42/labels`]: [{ name: 'ci' }],
    });
    const result = withRestFallback(run, io)('.', [
      'pr',
      'create',
      '--head',
      'claude/x',
      '--repo',
      REPO,
      '--base',
      'main',
      '--title',
      'perf: x',
      '--body-file',
      'pr-body.md',
      '--draft',
      '--label',
      'ci',
    ]);
    expect(result).toEqual({
      status: 0,
      stdout: 'https://github.com/JovieInc/Jovie/pull/42\n',
      stderr: '',
    });
    expect(calls[1]).toEqual([
      'api',
      '-X',
      'POST',
      `repos/${REPO}/pulls`,
      '-f',
      'title=perf: x',
      '-f',
      'head=claude/x',
      '-f',
      'base=main',
      '-f',
      'body=PR body\nRefs JOV-1',
      '-F',
      'draft=true',
    ]);
    expect(calls[2]).toEqual([
      'api',
      '-X',
      'POST',
      `repos/${REPO}/issues/42/labels`,
      '-f',
      'labels[]=ci',
    ]);
  });

  it('fails closed when a REST step fails, and stops there', () => {
    const { run, calls } = fakeGh({});
    const result = withRestFallback(run, io)('.', [
      'pr',
      'close',
      '7',
      '--repo',
      REPO,
      '--comment',
      'dup',
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`POST repos/${REPO}/issues/7/comments`);
    expect(calls).toHaveLength(2);
  });

  it('closes with its comment first', () => {
    const { run, calls } = fakeGh({
      [`POST repos/${REPO}/issues/7/comments`]: { id: 1 },
      [`PATCH repos/${REPO}/pulls/7`]: { number: 7, state: 'closed' },
    });
    expect(
      withRestFallback(run, io)('.', [
        'pr',
        'close',
        '7',
        '--repo',
        REPO,
        '--comment',
        'dup',
      ]).status
    ).toBe(0);
    expect(calls.slice(1).map(c => c.slice(2, 4))).toEqual([
      ['POST', `repos/${REPO}/issues/7/comments`],
      ['PATCH', `repos/${REPO}/pulls/7`],
    ]);
  });

  it('edits the body and views a PR in the porcelain JSON shape', () => {
    const pull = {
      number: 9,
      title: 'T',
      body: 'B',
      labels: [{ name: 'ci', id: 1 }],
      draft: true,
      changed_files: 3,
      html_url: 'https://github.com/JovieInc/Jovie/pull/9',
      head: { ref: 'h', sha: 'a'.repeat(40) },
      base: { ref: 'main', sha: 'b'.repeat(40) },
    };
    const { run } = fakeGh({
      [`PATCH repos/${REPO}/pulls/9`]: pull,
      [`GET repos/${REPO}/pulls/9`]: pull,
    });
    const gh = withRestFallback(run, io);
    expect(
      gh('.', ['pr', 'edit', '9', '--repo', REPO, '--body-file', 'pr-body.md'])
        .status
    ).toBe(0);
    const viewed = JSON.parse(
      gh('.', [
        'pr',
        'view',
        '9',
        '--repo',
        REPO,
        '--json',
        'number,labels,headRefOid,isDraft,changedFiles,closingIssuesReferences',
      ]).stdout
    );
    expect(viewed).toEqual({
      number: 9,
      labels: [{ name: 'ci' }],
      headRefOid: 'a'.repeat(40),
      isDraft: true,
      changedFiles: 3,
      closingIssuesReferences: [],
    });
  });

  it('marks ready and returns to draft through the session routes', () => {
    const { run, calls } = fakeGh({
      [`POST repos/${REPO}/pulls/5/ccr/ready_for_review`]: {},
      [`POST repos/${REPO}/pulls/5/ccr/convert_to_draft`]: {},
    });
    const gh = withRestFallback(run, io);
    expect(gh('.', ['pr', 'ready', '5', '--repo', REPO]).status).toBe(0);
    expect(gh('.', ['pr', 'ready', '5', '--undo', '--repo', REPO]).status).toBe(
      0
    );
    expect(calls.filter(c => c[0] === 'api').map(c => c[3])).toEqual([
      `repos/${REPO}/pulls/5/ccr/ready_for_review`,
      `repos/${REPO}/pulls/5/ccr/convert_to_draft`,
    ]);
  });

  it('waits out the client write spacing after the refused call, so a --once write is not deferred', () => {
    // The shared client counts the refused porcelain call as a write and, with
    // --once, defers any write sent within 1 s of the last one (exit 75).
    let clock = 0;
    let lastWrite = -Infinity;
    const calls = [];
    const run = (_cwd, args) => {
      calls.push(args);
      const write =
        args[0] !== 'api' || (args[1] === '-X' && args[2] !== 'GET');
      if (write && clock < lastWrite + 1000)
        return {
          status: 75,
          stdout: '',
          stderr: 'waits past budget (write-spacing)',
        };
      if (write) lastWrite = clock;
      if (args[0] !== 'api') return REFUSAL;
      return {
        status: 0,
        stdout: JSON.stringify({
          number: 42,
          html_url: 'https://github.com/JovieInc/Jovie/pull/42',
        }),
        stderr: '',
      };
    };
    const pauses = [];
    const gh = withRestFallback(run, {
      readFile: path => files[path],
      pause: ms => {
        pauses.push(ms);
        clock += ms;
      },
    });
    const result = gh('.', [
      'pr',
      'create',
      '--head',
      'claude/x',
      '--repo',
      REPO,
      '--base',
      'main',
      '--title',
      't',
      '--body-file',
      'pr-body.md',
      '--label',
      'ci',
    ]);
    expect(result.status).toBe(0);
    expect(pauses).toEqual([WRITE_GAP_MS, WRITE_GAP_MS]);
    expect(WRITE_GAP_MS).toBeGreaterThan(1000);
  });

  it('does not pause before a REST read', () => {
    const pauses = [];
    const { run } = fakeGh({ [`GET repos/${REPO}/issues/3`]: { body: 'x' } });
    const gh = withRestFallback(run, {
      readFile: path => files[path],
      pause: ms => pauses.push(ms),
    });
    expect(
      gh('.', ['issue', 'view', '3', '--repo', REPO, '--json', 'body']).status
    ).toBe(0);
    expect(pauses).toEqual([]);
  });
});

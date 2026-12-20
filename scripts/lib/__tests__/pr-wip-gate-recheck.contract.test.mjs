import { describe, expect, it } from 'vitest';
import { postCreateRecheck } from '../pr-wip-gate.mjs';

// Admission reads the key's holders, then the PR is created, so two
// publications can both pass. After create, the later PR closes itself.
describe('post-create claim recheck (pr-admission.tla.ts probe pr-open-no-recheck)', () => {
  const made = {
    status: 0,
    stdout: 'https://github.com/JovieInc/Jovie/pull/12\n',
  };
  const run = (replies, a = {}) => {
    const calls = [];
    const closes = [];
    const rows = [];
    const out = [];
    const result = postCreateRecheck(
      {
        repo: '.',
        branch: 'glm/jov-7-b',
        base: 'main',
        linearKey: 'JOV-7',
        ...a,
      },
      made,
      {
        execute: (_cmd, args) => {
          calls.push(args);
          const reply = replies.shift() ?? replies.last;
          return {
            status: reply[0],
            stdout: JSON.stringify(reply[1]),
            stderr: '',
          };
        },
        github: (_repo, args) => {
          closes.push(args);
          return { status: 0, stdout: '', stderr: '' };
        },
        log: line => out.push(line),
        record: row => rows.push(row),
      }
    );
    return { result, calls, closes, rows, out };
  };

  it('closes the later PR on a key and names the survivor', () => {
    const { result, calls, closes } = run([
      [3, { known: true, duplicate: true, duplicateOf: 10 }],
    ]);
    expect(calls[0]).toEqual(
      expect.arrayContaining(['recheck', '--pr', '12', '--linear-key', 'JOV-7'])
    );
    expect(result).toMatchObject({
      duplicate: true,
      duplicateOf: 10,
      closed: true,
    });
    expect(closes[0].slice(0, 3)).toEqual(['pr', 'close', '12']);
    expect(closes[0].join(' ')).toMatch(/#10/);
  });

  it('keeps the earliest PR', () => {
    const { result, closes } = run([[0, { known: true, duplicate: false }]]);
    expect(result).toMatchObject({ checked: true, duplicate: false });
    expect(closes).toEqual([]);
  });

  it('retries an unreadable recheck, then reports it instead of guessing', () => {
    const replies = [
      [75, { known: false }],
      [75, { known: false }],
      [75, { known: false }],
    ];
    const { result, calls, closes, rows, out } = run(replies);
    expect(calls).toHaveLength(3);
    expect(result).toMatchObject({ checked: false, unverified: true });
    expect(closes).toEqual([]);
    expect(rows.at(-1)).toMatchObject({
      cmd: 'post-create-recheck',
      unverified: true,
    });
    expect(out.join('\n')).toMatch(/FAIL/);
  });

  it('checks the marketing claim key and skips publications that claim nothing', () => {
    const { calls } = run([[0, { known: true, duplicate: false }]], {
      linearKey: '',
      claimKey: 'marketing:home:hero',
      marketingSurface: true,
    });
    expect(calls[0]).toEqual(
      expect.arrayContaining([
        '--claim-key',
        'marketing:home:hero',
        '--marketing-surface',
      ])
    );
    expect(run([], { linearKey: '' }).result).toEqual({ checked: false });
  });
});

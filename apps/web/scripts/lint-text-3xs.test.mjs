import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runLintText3xs } from './lint-text-3xs.mjs';

describe('lint-text-3xs cli', () => {
  const run = (argv, { count, matches = [] } = {}) => {
    const baselinePath = join(
      mkdtempSync(join(tmpdir(), 'text-3xs-')),
      'baseline.json'
    );
    writeFileSync(
      baselinePath,
      JSON.stringify({ _comment: 'test', count: 5 }, null, 2)
    );
    const out = [];
    const err = [];
    const code = runLintText3xs(argv, {
      baselinePath,
      count: () => count,
      collectMatches: () => matches,
      log: line => out.push(line),
      error: line => err.push(line),
    });
    return {
      code,
      out: out.join('\n'),
      err: err.join('\n'),
      baseline: JSON.parse(readFileSync(baselinePath, 'utf8')),
    };
  };

  it('lists matches without failing the guard', () => {
    const matches = [
      { file: 'apps/web/x.tsx', line: 1, snippet: "className='text-3xs'" },
    ];
    const result = run(['--list'], { count: 1, matches });
    expect(result.code).toBe(0);
    expect(result.out).toContain('apps/web/x.tsx:1');
    expect(result.out).toContain('text-3xs: 1 occurrence(s)');
  });

  it('fails when count exceeds baseline', () => {
    const result = run([], { count: 6 });
    expect(result.code).toBe(1);
    expect(result.err).toContain('text-3xs regression: 6 > baseline 5');
  });

  it('passes shrink with notice', () => {
    const result = run([], { count: 4 });
    expect(result.code).toBe(0);
    expect(result.out).toContain('debt shrank');
    expect(result.out).toContain('text-3xs guard ok (4/5)');
  });

  it('--update writes the new floor', () => {
    const result = run(['--update'], { count: 3 });
    expect(result.code).toBe(0);
    expect(result.baseline.count).toBe(3);
    expect(result.out).toContain('baseline updated');
  });
});

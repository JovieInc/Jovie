import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { reportPushedTreeBudget } from '../projected-tree-budget.mjs';
import { HYGIENE_LIMITS } from '../repo-hygiene-limits.mjs';

const HEAD = '3'.repeat(40);
const TREE = '8'.repeat(40);
const MAX = HYGIENE_LIMITS.maxTrackedBytes;

describe('pushed main tree budget', () => {
  it('annotates unavailable measurement without failing main certification', () => {
    const script = fileURLToPath(
      new URL('../projected-tree-budget.mjs', import.meta.url)
    );
    const result = spawnSync(process.execPath, [script, '--pushed-tree'], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_SHA: '' },
    });
    expect(result.status).toBe(0);
    expect(result.stderr).toContain(
      '::warning::Could not measure pushed main tree: GITHUB_SHA is not a full SHA'
    );
  });

  it.each([
    [Math.floor(MAX * 0.95), /past the 80% plan line/],
    [Math.floor(MAX * 0.95) + 1, /shrink tracked bytes/],
    [MAX + 1, /over budget/],
  ])('reports %i tracked bytes without failing the push', (bytes, warning) => {
    const logs = [];
    reportPushedTreeBudget({
      headSha: HEAD,
      git: args => {
        if (args[0] === 'rev-parse') {
          expect(args).toEqual(['rev-parse', '--verify', `${HEAD}^{tree}`]);
          return TREE;
        }
        expect(args).toEqual(['ls-tree', '-r', '-t', '-l', '-z', TREE]);
        return `100644 blob ${'f'.repeat(40)} ${bytes}\tpayload.bin\0`;
      },
      log: line => logs.push(line),
    });
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatch(/^::warning::Pushed main tree: /);
    expect(logs[0]).toMatch(warning);
    expect(logs[1]).toContain(`${bytes} tracked regular-file bytes (${HEAD})`);
  });
});

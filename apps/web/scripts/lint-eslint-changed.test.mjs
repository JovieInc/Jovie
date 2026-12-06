import { expect, it, vi } from 'vitest';
import { run } from './lint-eslint-changed.mjs';

it('runs UI-feel for stylesheet-only changes', () => {
  const spawn = vi
    .fn()
    .mockReturnValueOnce({ status: 0, stdout: 'apps/web/styles/surface.css\n' })
    .mockReturnValueOnce({ status: 1 });
  const status = run({ spawn, worktree: false, log() {} });
  expect(status).toBe(1);
  expect(spawn.mock.calls[1].slice(0, 2)).toEqual([
    'node',
    ['scripts/lint-ui-feel.mjs', '--changed', 'origin/main'],
  ]);
});

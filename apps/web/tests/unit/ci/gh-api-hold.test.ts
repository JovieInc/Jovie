import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../../../..');

it('reports an out-of-budget reset when a rate-limit error has a large stdout body', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'gh-api-hold-'));
  try {
    const fakeGh = resolve(root, 'gh');
    writeFileSync(
      fakeGh,
      `#!/usr/bin/env bash
if [[ "$2" == rate_limit ]]; then
echo "$(( $(date +%s) + 10000 ))"
exit 0
fi
echo 'gh: API rate limit exceeded (HTTP 403)' >&2
printf '%0200000d\\n' 0
exit 1
`,
      { mode: 0o700 }
    );
    const result = spawnSync(
      'bash',
      [
        resolve(repoRoot, '.github/scripts/gh-api-hold.sh'),
        'api',
        'repos/example/example',
      ],
      {
        encoding: 'utf8',
        timeout: 5_000,
        env: {
          ...process.env,
          GH_API_HOLD_BIN: fakeGh,
          GH_API_HOLD_BUDGET_SECONDS: '480',
          GH_API_HOLD_TOKEN_CAP_SECONDS: '480',
        },
      }
    );

    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/resets at \d+/);
    expect(result.stderr).toContain('outside the 480s budget');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

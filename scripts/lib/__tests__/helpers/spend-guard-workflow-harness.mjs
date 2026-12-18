/**
 * Workflow-shell harness for the spend guard (TIM-284).
 *
 * Executes the real `spend-guard.yml` step bodies with only the Vercel
 * transport and Slack webhook replaced by fixtures: no production request and
 * no real webhook. Split from spend-guard.test.mjs to stay under the
 * shrink-only size budget.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = readFileSync(
  new URL('../../../../.github/workflows/spend-guard.yml', import.meta.url),
  'utf8'
);
export function stepSource(name) {
  const section = workflow
    .split(`      - name: ${name}\n`)[1]
    ?.split('\n      - name:')[0];
  assert.ok(section, `missing workflow step ${name}`);
  return section;
}
export function runStep(name, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'spend-guard-test-'));
  try {
    mkdirSync(join(dir, 'bin'));
    // Execute the real workflow shell. Only its external provider and Slack
    // transports are fixtures; no production request or real webhook is used.
    writeFileSync(
      join(dir, 'bin/node'),
      '#!/bin/bash\n[ "$FIXTURE_READ" != error ] || exit 42\nprintf "%s" "$FIXTURE_REPORT"\n',
      { mode: 0o755 }
    );
    writeFileSync(
      join(dir, 'bin/curl'),
      '#!/bin/bash\nset -eu\nfail=false\nout=""\nwhile [ "$#" -gt 0 ]; do\ncase "$1" in --fail) fail=true;; --output) shift; out="$1";; esac\nshift\ndone\n[ "$fail" = true ] || exit 91\n[ "$FIXTURE_HTTP" != error ] || exit 22\nprintf "%s" "$FIXTURE_BODY" > "$out"\n',
      { mode: 0o755 }
    );
    const script = stepSource(name)
      .split('        run: |\n')[1]
      .split('\n')
      .map(line => line.replace(/^          /, ''))
      .join('\n');
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const result = spawnSync('bash', ['-c', script], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 5000,
      env: {
        ...process.env,
        PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
        GITHUB_OUTPUT: output,
        VERCEL_TOKEN: 'fixture-only',
        SLACK_WEBHOOK_URL: 'https://invalid.example/fixture',
        MESSAGE: 'fixture alert',
        FIXTURE_REPORT: '{"alert":false,"message":"healthy fixture"}',
        FIXTURE_BODY: 'ok',
        FIXTURE_HTTP: 'ok',
        ...env,
      },
    });
    return {
      ...result,
      output: readFileSync(output, 'utf8'),
      report: (() => {
        try {
          return JSON.parse(
            readFileSync(join(dir, 'spend-report.json'), 'utf8')
          );
        } catch {
          return null;
        }
      })(),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The Vercel CLI stand-in for the spend-guard provider test. It answers the
 * committed command shapes only, refuses the command CLI 68 removed, and can
 * model a pre-68 CLI (FIXTURE_CLI=legacy) or an unreadable current billing day
 * (FIXTURE_READ=project).
 */
export const SPEND_GUARD_FIXTURE_CLI = `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes('--apply') || args.includes('PATCH')) process.exit(91);
// CLI 68 moved \`vercel usage\` under \`vercel billing usage\`. TIM-284: the guard
// must survive that rename, so the fixture refuses the old command the way the
// real CLI does.
const currentCli = process.env.FIXTURE_CLI !== 'legacy';
if (currentCli && args[0] === 'usage') {
  console.error("Error: unknown command 'usage'");
  process.exit(1);
}
if (!currentCli && args[0] === 'billing' && args[1] === 'usage') {
  console.error("Error: unknown command 'billing usage'");
  process.exit(1);
}
if (args.includes('budgets')) {
  if (process.env.FIXTURE_READ === 'budget') {
    console.log(JSON.stringify({ budget: null }));
  } else {
    console.log(JSON.stringify({ budget: { scope: 'team', amount: 250, amountUnit: 'usd' }, spend: { currentSpend: 40 } }));
  }
} else if (args.includes('--breakdown')) {
  const data = Array.from({ length: 8 }, (_, i) => ({
    periodKey: '2026-12-' + String(i + 1).padStart(2, '0'),
    services: [{ name: "CDN Requests", cost: i === 7 ? 100 : 10 }],
  }));
  console.log(JSON.stringify({ breakdown: { data } }));
} else if (args.includes('--group-by')) {
  if (process.env.FIXTURE_READ === 'project' && args.includes('2026-12-08')) process.exit(42);
  if (args.includes('--since') && args[args.indexOf('--since') + 1] === '2026-12-08') {
    console.error("Error: Billing cost data is unavailable for 2026-12-08 through 2026-12-08. This does not mean usage was zero.");
    process.exit(1);
  }
  console.log(JSON.stringify({ groupBy: { data: [] } }));
} else {
  console.log(JSON.stringify({ projects: [], deployments: [] }));
}
`;

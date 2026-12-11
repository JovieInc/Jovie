import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  authorize,
  CONTROLLER_WORKFLOW_ID,
  controllerRun,
  gh,
  NEWER,
  RELEASE,
  readQuotaReset,
  tempRoot,
} from './fixtures/ios-testflight-activation';

describe.skipIf(!gh)('iOS TestFlight release authorization (real gh)', () => {
  it('defers an installation 403 whose reset is outside the Authorize budget', async () => {
    const installation = {
      path: 'actions/workflows/production-controller.yml',
      message: 'API rate limit exceeded for installation',
    };
    const summary = join(tempRoot('jovie-testflight-summary-'), 'summary');
    writeFileSync(summary, '');
    const firstRead = await authorize(
      { quota: installation },
      { GITHUB_STEP_SUMMARY: summary }
    );
    const { iso: resetIso } = readQuotaReset(firstRead.stderr);
    const sentence = `Installation quota resets at ${resetIso}. Deferring TestFlight publication of ${RELEASE} to the next reconciliation. No release was authorized.`;
    expect(firstRead.code, firstRead.stderr).toBe(0);
    expect(firstRead.outputs.authorized).toBe('false');
    expect(firstRead.outputs.release_sha).toBe('');
    expect(firstRead.stderr).toContain('outside the 480s budget');
    expect(firstRead.stdout).toContain(`::warning::${sentence}`);
    expect(readFileSync(summary, 'utf8').trim()).toBe(sentence);
    expect(firstRead.requests.some(path => path.includes('rate_limit'))).toBe(
      true
    );

    writeFileSync(summary, '');
    const afterProof = await authorize(
      {
        quota: {
          path: 'actions/workflows/ios-testflight.yml',
          message: 'API rate limit exceeded for installation',
        },
      },
      { GITHUB_STEP_SUMMARY: summary }
    );
    const { iso: laterIso } = readQuotaReset(afterProof.stderr);
    const laterSentence = `Installation quota resets at ${laterIso}. Deferring TestFlight publication of ${RELEASE} to the next reconciliation. No release was authorized.`;
    expect(afterProof.code, afterProof.stderr).toBe(0);
    expect(afterProof.outputs.authorized).toBe('false');
    expect(afterProof.outputs.release_sha).toBe('');
    expect(afterProof.stdout).toContain(`::warning::${laterSentence}`);
    expect(readFileSync(summary, 'utf8').trim()).toBe(laterSentence);
  });

  it('formats a deferred reset with BSD date when GNU -d is rejected', async () => {
    const root = tempRoot('jovie-testflight-bsd-date-');
    const summary = join(root, 'summary');
    const dateLog = join(root, 'date.log');
    const dateBin = join(root, 'bin');
    const layoutBin = join(root, 'macos-layout', 'bin');
    const layoutUsrBin = join(root, 'macos-layout', 'usr', 'bin');
    mkdirSync(dateBin);
    mkdirSync(layoutBin, { recursive: true });
    mkdirSync(layoutUsrBin, { recursive: true });
    const hostDate = execFileSync('bash', ['-c', 'command -v date'], {
      encoding: 'utf8',
    }).trim();
    expect(hostDate).toMatch(/^\/[\w./-]+$/);
    const fixtureDate = join(layoutBin, 'date');
    writeFileSync(
      fixtureDate,
      `#!/usr/bin/env bash
set -euo pipefail
exec ${hostDate} "$@"
`,
      { mode: 0o755 }
    );
    writeFileSync(summary, '');
    writeFileSync(
      join(dateBin, 'date'),
      `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$DATE_LOG"
resolve_real_date() {
  local candidate candidates="\${DATE_CANDIDATES:-/bin/date:/usr/bin/date}"
  local IFS=':'
  for candidate in $candidates; do
    if [ -n "$candidate" ] && [ -f "$candidate" ] && [ -x "$candidate" ]; then
      printf '%s\\n' "$candidate"
      return 0
    fi
  done
  echo "date: no real date binary on DATE_CANDIDATES" >&2
  return 1
}
has_d=0
has_r=0
prev=""
epoch=""
for arg in "$@"; do
  if [ "$arg" = "-d" ]; then
    has_d=1
  fi
  if [ "$prev" = "-r" ]; then
    has_r=1
    epoch="$arg"
  fi
  prev="$arg"
done
if [ "$has_d" -eq 1 ]; then
  echo "date: illegal option -- d" >&2
  exit 1
fi
if [ "$has_r" -eq 1 ]; then
  node -e 'const epoch = Number(process.argv[1]); if (!Number.isFinite(epoch)) process.exit(1); process.stdout.write(new Date(epoch * 1000).toISOString().slice(0, 19) + "Z\\n");' "$epoch"
  exit 0
fi
real="$(resolve_real_date)" || exit 1
printf 'resolved %s\\n' "$real" >> "$DATE_LOG"
exec "$real" "$@"
`,
      { mode: 0o755 }
    );
    const result = await authorize(
      {
        quota: {
          path: 'actions/workflows/production-controller.yml',
          message: 'API rate limit exceeded for installation',
        },
      },
      {
        DATE_CANDIDATES: `${join(layoutUsrBin, 'date')}:${fixtureDate}`,
        DATE_LOG: dateLog,
        GITHUB_STEP_SUMMARY: summary,
        PATH: `${dateBin}:${process.env.PATH}`,
      }
    );
    const { iso: resetIso } = readQuotaReset(result.stderr);
    const sentence = `Installation quota resets at ${resetIso}. Deferring TestFlight publication of ${RELEASE} to the next reconciliation. No release was authorized.`;
    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).not.toContain('could not format the reset instant');
    expect(result.stdout).toContain(`::warning::${sentence}`);
    expect(readFileSync(summary, 'utf8').trim()).toBe(sentence);
    const dateCalls = readFileSync(dateLog, 'utf8');
    expect(dateCalls).toContain('-d ');
    expect(dateCalls).toContain('-r ');
    expect(dateCalls).toContain(`resolved ${fixtureDate}`);
    expect(dateCalls).not.toContain('/usr/bin/date');
    expect(dateCalls).not.toContain(`resolved ${join(layoutUsrBin, 'date')}`);
  });

  it('keeps a permission 403 and a missing reset fatal', async () => {
    const summary = join(tempRoot('jovie-testflight-summary-'), 'summary');
    writeFileSync(summary, '');
    const denied = await authorize(
      {
        quota: {
          path: 'actions/workflows/production-controller.yml',
          message: 'Resource not accessible by integration',
        },
      },
      { GITHUB_STEP_SUMMARY: summary }
    );
    expect(denied.code).toBe(1);
    expect(denied.outputs.authorized).toBe('false');
    expect(denied.stdout).not.toContain('::warning::');
    expect(denied.stdout).not.toContain('Deferring TestFlight publication');
    expect(readFileSync(summary, 'utf8')).toBe('');
    expect(denied.requests.some(path => path.includes('rate_limit'))).toBe(
      false
    );

    const missingReset = await authorize(
      {
        quota: {
          path: 'actions/workflows/production-controller.yml',
          message: 'API rate limit exceeded for installation',
          resetInSeconds: null,
        },
      },
      { GITHUB_STEP_SUMMARY: summary }
    );
    expect(missingReset.code).toBe(1);
    expect(missingReset.stderr).toContain('no x-ratelimit-reset');
    expect(missingReset.stdout).not.toContain('::warning::');
    expect(readFileSync(summary, 'utf8')).toBe('');
  });

  it('authorizes the exact verified current main as the first release', async () => {
    const result = await authorize({});
    expect(result.code, result.stderr).toBe(0);
    expect(result.outputs).toMatchObject({
      authorized: 'true',
      release_sha: RELEASE,
      baseline_sha: '',
      already_released: 'false',
    });
    expect(result.stdout).toContain('first verified release');
  });

  it.each([
    [
      'a non-controller trigger path',
      { TRIGGER_RUN_PATH: '.github/workflows/ci.yml' },
    ],
    ['a failed controller run', { TRIGGER_RUN_CONCLUSION: 'failure' }],
    ['a non-main trigger branch', { TRIGGER_HEAD_BRANCH: 'feature' }],
    ['a fork head repository', { TRIGGER_HEAD_REPOSITORY: 'fork/Jovie' }],
    ['an abbreviated head SHA', { TRIGGER_HEAD_SHA: 'abc123' }],
  ])('rejects %s before any release evidence', async (_name, env) => {
    const result = await authorize({}, env);
    expect(result.code).toBe(1);
    expect(result.outputs.authorized).toBe('false');
    expect(result.requests).toEqual([]);
  });

  it('cross-proves workflow identity by id, not by run name', async () => {
    const renamed = await authorize({
      controllerRun: controllerRun({ workflow_id: 999 }),
    });
    expect(renamed.code).toBe(1);
    expect(renamed.outputs.authorized).toBe('false');
    const impostor = await authorize({
      controllerWorkflow: {
        id: CONTROLLER_WORKFLOW_ID,
        name: 'Production Controller',
        path: '.github/workflows/other.yml',
      },
    });
    expect(impostor.code).toBe(1);
  });

  it('rejects contradictory source identity and allows a verified ancestor as main advances', async () => {
    const supersededController = await authorize({
      controllerRun: controllerRun({
        display_title: `Production Controller ${NEWER} from CI 78 attempt 1`,
      }),
    });
    expect(supersededController.code).toBe(1);
    expect(supersededController.outputs.authorized).toBe('false');
    const mainMoved = await authorize({ mainSha: NEWER });
    expect(mainMoved.code).toBe(0);
    expect(mainMoved.outputs.authorized).toBe('true');
    expect(mainMoved.outputs.release_sha).toBe(RELEASE);
  });

  it('pins the same verified source when main advances before admission', async () => {
    const result = await authorize({ mainSha: NEWER });
    expect(result.code, result.stderr).toBe(0);
    expect(result.outputs.authorized).toBe('true');
    expect(result.outputs.release_sha).toBe(RELEASE);
  });
});

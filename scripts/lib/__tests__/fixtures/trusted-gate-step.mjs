import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { commissioned } from './golden-path-commissioning.mjs';

const root = resolve(import.meta.dirname, '../../../..');
export const LIVE_BASE = 'c'.repeat(40);
export const DEPLOYMENT = 'dpl_7Gu4wr3uUeGn8jkVhWFBq4Z6n5Xa';
export const promoteSteps = () =>
  /** @type {any} */ (
    yamlLoad(
      readFileSync(
        join(root, '.github/workflows/production-release.yml'),
        'utf8'
      )
    )
  ).jobs['promote-production'].steps;

export function toolingPaths() {
  const step = promoteSteps().find(
    s => s.name === 'Checkout trusted promotion gate tooling'
  );
  return step.with['sparse-checkout']
    .trim()
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

export function copyRepoFiles(dest, paths) {
  for (const rel of paths) {
    const target = join(dest, rel);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, rel), target);
  }
}

function writeExecutable(path, body) {
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

/**
 * Runs the promote job's journey-gate shell. Vercel, curl, git, and gh are
 * local stand-ins so the proof does not touch production or GitHub.
 */
export function runTrustedGate(candidateCli, candidateSha, curl = '') {
  const workspace = mkdtempSync(
    join(realpathSync(tmpdir()), 'promo-gate-step-')
  );
  const paths = toolingPaths();
  copyRepoFiles(workspace, paths);
  writeFileSync(join(workspace, 'scripts/promotion-gate-ci.mjs'), candidateCli);
  copyRepoFiles(join(workspace, 'promotion-gate-tooling'), paths);
  writeFileSync(
    join(
      workspace,
      'promotion-gate-tooling/.github/ci-harness/golden-path-commissioning.json'
    ),
    JSON.stringify(commissioned)
  );
  const bin = join(workspace, '.proof-bin');
  const inspectFile = join(workspace, 'proof-inspect.json');
  const buildInfoFile = join(workspace, 'proof-build-info.json');
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    inspectFile,
    JSON.stringify({
      id: DEPLOYMENT,
      url: 'jovie-abc.vercel.app',
      readyState: 'READY',
      target: 'production',
      meta: { githubCommitSha: 'd'.repeat(40) },
    })
  );
  writeFileSync(
    buildInfoFile,
    JSON.stringify({
      commitSha: LIVE_BASE,
      deploymentId: DEPLOYMENT,
      environment: 'production',
    })
  );
  writeExecutable(
    join(bin, 'git'),
    '#!/bin/sh\ncase " $* " in\n  *" diff "*) printf \'%s\\n\' \'apps/web/lib/auth/session.ts\' ;;\nesac\nexit 0\n'
  );
  writeExecutable(
    join(bin, 'gh'),
    "#!/bin/sh\necho 'proof gh unavailable' >&2\nexit 1\n"
  );
  writeExecutable(
    join(bin, 'curl'),
    curl || `#!/bin/sh\ncat '${buildInfoFile}'\n`
  );
  const vercelDir = join(workspace, 'node_modules/.bin');
  mkdirSync(vercelDir, { recursive: true });
  writeExecutable(
    join(vercelDir, 'vercel'),
    `#!/bin/sh\ncat '${inspectFile}'\n`
  );
  const runnerTemp = join(workspace, 'runner-temp');
  const githubOutput = join(workspace, 'github-output.txt');
  mkdirSync(runnerTemp);
  const gateStep = promoteSteps().find(s => s.id === 'journey-gate');
  const result = spawnSync('bash', ['-euo', 'pipefail', '-c', gateStep.run], {
    cwd: workspace,
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      HOME: workspace,
      GITHUB_WORKSPACE: workspace,
      RUNNER_TEMP: runnerTemp,
      GITHUB_OUTPUT: githubOutput,
      CANDIDATE_SHA: candidateSha,
      PROMOTION_JOURNEY_OVERRIDE: '',
      VERCEL_ORG_ID: 'team_proof',
      VERCEL_TOKEN: 'unused',
      VERCEL_PROJECT_ID: 'unused',
      REPO: 'JovieInc/Jovie',
      GH_TOKEN: 'proof-token',
      GITHUB_TOKEN: '',
    },
  });
  const read = rel =>
    readFileSync(join(runnerTemp, 'journey-gate', rel), 'utf8');
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    output: readFileSync(githubOutput, 'utf8'),
    range: JSON.parse(read('range.json')),
    decision: JSON.parse(read('decision.json')),
    cleanup: () => rmSync(workspace, { recursive: true, force: true }),
  };
}

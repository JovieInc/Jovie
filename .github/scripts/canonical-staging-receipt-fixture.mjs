import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

export function cliFixture(f) {
  const root = mkdtempSync(join(tmpdir(), 'canonical-stage-test-'));
  // The controller reads this helper from its workflow-revision checkout.
  const workflowScripts = join(root, '.rate-limit-hold', '.github', 'scripts');
  mkdirSync(workflowScripts, { recursive: true });
  copyFileSync(
    join(import.meta.dirname, 'staging-identity-read.sh'),
    join(workflowScripts, 'staging-identity-read.sh')
  );
  writeFileSync(
    join(root, 'staging-completion.json'),
    JSON.stringify(f.completion)
  );
  writeFileSync(
    join(root, 'staging-deployment-receipt.json'),
    JSON.stringify(f.deployment)
  );
  execFileSync(
    'zip',
    [
      '-q',
      'evidence.zip',
      'staging-completion.json',
      'staging-deployment-receipt.json',
    ],
    { cwd: root }
  );
  writeFileSync(join(root, 'routes.json'), JSON.stringify(f.routes));
  writeFileSync(
    join(root, 'gh'),
    `#!/usr/bin/env node\nconst fs=require('node:fs');const route=process.argv[3];if(process.env.TEST_TRANSPORT_FAILURE==='rate'){process.stderr.write('gh: API rate limit exceeded for installation ID 1. (HTTP 403)\\n');process.exit(1);}if(process.env.TEST_TRANSPORT_FAILURE)process.exit(9);if(route.endsWith('/zip'))process.stdout.write(fs.readFileSync(${JSON.stringify(join(root, 'evidence.zip'))}));else{const row=JSON.parse(fs.readFileSync(${JSON.stringify(join(root, 'routes.json'))},'utf8'))[route];if(!row)process.exit(8);process.stdout.write(JSON.stringify(row));}\n`
  );
  chmodSync(join(root, 'gh'), 0o755);
  return {
    root,
    env: {
      ...process.env,
      PATH: root + delimiter + process.env.PATH,
      REPOSITORY: f.canonical.repository,
      EXPECTED_SHA: f.canonical.expectedSha,
      CANONICAL_STAGING_IDENTITY: JSON.stringify(f.canonical.identity),
      RUNNER_TEMP: root,
      GITHUB_WORKSPACE: root,
      STAGING_IDENTITY_BACKOFF_SECONDS: '0',
    },
  };
}

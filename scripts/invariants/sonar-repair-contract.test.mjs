import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { load as loadYaml } from 'js-yaml';

import { readInvariantRegistry } from './registry.mjs';
import {
  SONAR_REPAIR_INVARIANT_ID,
  SONAR_REPAIR_SCHEMA,
  validateSonarRepairContract,
  validateSonarRepairSources,
} from './sonar-repair-contract.mjs';

function fixture({ command, workflow, properties }) {
  const root = mkdtempSync(join(tmpdir(), 'sonar-repair-contract-'));
  mkdirSync(join(root, '.claude/commands'), { recursive: true });
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  writeFileSync(join(root, '.claude/commands/sonar-fix.md'), command);
  writeFileSync(join(root, '.github/workflows/sonarcloud.yml'), workflow);
  writeFileSync(join(root, '.sonarcloud.properties'), properties);
  writeFileSync(join(root, 'sonar-project.properties'), properties);
  return root;
}

describe('JOV-INV-036 Sonar repair contract', () => {
  for (const [
    name,
    mutate,
  ] of /** @type {Array<[string, (source: string) => string]>} */ ([
    [
      'missing scanner revision',
      source => source.replace(/^\s+args: -Dsonar\.scm\.revision=.*$/m, ''),
    ],
    [
      'wrapper revision',
      source =>
        source.replace(
          'args: -Dsonar.scm.revision=${{ github.event.workflow_run.head_sha || github.sha }}',
          'args: -Dsonar.scm.revision=${{ github.sha }}'
        ),
    ],
    [
      'missing manual fallback',
      source =>
        source.replace(
          'args: -Dsonar.scm.revision=${{ github.event.workflow_run.head_sha || github.sha }}',
          'args: -Dsonar.scm.revision=${{ github.event.workflow_run.head_sha }}'
        ),
    ],
    [
      'wrong checkout revision',
      source =>
        source.replace(
          'ref: ${{ github.event.workflow_run.head_sha || github.sha }}',
          'ref: ${{ github.sha }}'
        ),
    ],
    [
      'commented revision',
      source =>
        source.replace(
          'args: -Dsonar.scm.revision=',
          '# args: -Dsonar.scm.revision='
        ),
    ],
    [
      'later argument override',
      source =>
        source.replace(
          'args: -Dsonar.scm.revision=${{ github.event.workflow_run.head_sha || github.sha }}',
          'args: -Dsonar.scm.revision=${{ github.event.workflow_run.head_sha || github.sha }} -Dsonar.scm.revision=wrong'
        ),
    ],
    ['malformed YAML', () => 'jobs: ['],
  ])) {
    it(`rejects ${name}`, () => {
      const readSource = path =>
        readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
      const errors = validateSonarRepairSources(
        fixture({
          command: readSource('.claude/commands/sonar-fix.md'),
          workflow: mutate(readSource('.github/workflows/sonarcloud.yml')),
          properties: readSource('sonar-project.properties'),
        })
      );
      assert.ok(
        errors.includes(
          'Sonar scan revision must match the producer checkout with a workflow SHA fallback'
        )
      );
    });
  }

  for (const [name, setting] of [
    ['missing heap override', ''],
    ['original exhausted heap', 'sonar.javascript.node.maxspace=4096'],
    ['commented override', '# sonar.javascript.node.maxspace=8192'],
    ['invalid unit suffix', 'sonar.javascript.node.maxspace=8192MB'],
    [
      'later undersized override',
      'sonar.javascript.node.maxspace=8192\nsonar.javascript.node.maxspace=4096',
    ],
    ['unbounded runner allocation', 'sonar.javascript.node.maxspace=16384'],
    [
      'indented later override',
      'sonar.javascript.node.maxspace=8192\n sonar.javascript.node.maxspace=4096',
    ],
    [
      'colon later override',
      'sonar.javascript.node.maxspace=8192\nsonar.javascript.node.maxspace:4096',
    ],
    [
      'whitespace later override',
      'sonar.javascript.node.maxspace=8192\nsonar.javascript.node.maxspace 4096',
    ],
  ]) {
    it(`rejects ${name}`, () => {
      const readSource = path =>
        readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
      const properties = readSource('sonar-project.properties').replace(
        /^sonar\.javascript\.node\.maxspace=.*\n?/gm,
        ''
      );
      const errors = validateSonarRepairSources(
        fixture({
          command: readSource('.claude/commands/sonar-fix.md'),
          workflow: readSource('.github/workflows/sonarcloud.yml'),
          properties: `${properties}\n${setting}\n`,
        })
      );
      assert.deepEqual(errors, [
        'Sonar CI analyzer heap must use the configured 8192 MB budget',
      ]);
    });
  }

  it('accepts the checked-in Sonar prevention path', () => {
    assert.deepEqual(validateSonarRepairContract(), []);
    const invariant = readInvariantRegistry().invariants.find(
      item => item.id === SONAR_REPAIR_INVARIANT_ID
    );
    assert.ok(invariant);
    assert.equal(invariant.policy.value.schema, SONAR_REPAIR_SCHEMA);
  });

  it('deliberate red: rejects stale develop and success-before-scan guidance', () => {
    const errors = validateSonarRepairSources(
      fixture({
        command:
          'git checkout develop\nDo NOT wait for CI\nAll SonarCloud issues resolved!',
        workflow: 'run: echo skipped',
        properties:
          'sonar.sources=apps/web/app\nsonar.exclusions=\\\n  apps/web/app/**\n\n',
      })
    );
    assert.ok(errors.some(error => error.includes('git checkout develop')));
    assert.ok(errors.some(error => error.includes('without a scan')));
  });

  it('deliberate red: rejects product-wide test exclusions', () => {
    const errors = validateSonarRepairSources(
      fixture({
        command: '',
        workflow:
          'echo "SONAR_TOKEN is not configured; SonarCloud analysis did not run." >&2\nexit 1',
        properties:
          'sonar.sources=apps/web/app,apps/web/lib\nsonar.exclusions=\\\n  apps/web/lib/**,\\\n  **/*.a11y-red.tsx\n\n',
      })
    );
    assert.ok(
      errors.some(error => error.includes('apps/web/lib/**')),
      errors.join('\n')
    );
    assert.ok(
      errors.some(error => error.includes('not bound to one fixture file')),
      errors.join('\n')
    );
  });

  it('rejects an unrelated failure that leaves missing scans green', () => {
    const errors = validateSonarRepairSources(
      fixture({
        command: '',
        workflow: 'run: exit 1\nrun: echo "scan skipped"',
        properties: 'sonar.sources=apps/web/app\nsonar.exclusions=\\\n\n',
      })
    );
    assert.ok(errors.some(error => error.includes('without a scan')));
  });

  it('rejects a scan that cannot recover from Automatic Analysis being on', () => {
    const errors = validateSonarRepairSources(
      fixture({
        command: '',
        workflow:
          'echo "SONAR_TOKEN is not configured; SonarCloud analysis did not run." >&2\nexit 1\nuses: SonarSource/sonarqube-scan-action',
        properties: 'sonar.sources=apps/web/app\nsonar.exclusions=\\\n\n',
      })
    );
    assert.ok(
      errors.some(error => error.includes('Automatic Analysis')),
      errors.join('\n')
    );
  });
});

describe('SonarCloud token validation', () => {
  /** @param {string[]} responses */
  function validateToken(responses) {
    const workflow =
      /** @type {{ jobs: { sonarcloud: { steps: { name?: string, run?: string }[] } } }} */ (
        loadYaml(
          readFileSync(
            new URL('../../.github/workflows/sonarcloud.yml', import.meta.url),
            'utf8'
          )
        )
      );
    const validation = workflow.jobs.sonarcloud.steps.find(
      step => step.name === 'Validate SonarCloud token before the scan'
    );
    assert.ok(validation?.run);

    const result = spawnSync(
      'bash',
      [
        '--noprofile',
        '--norc',
        '-eo',
        'pipefail',
        '-c',
        [
          'exec 3<<<"$1"',
          'curl() {',
          '  echo "validation request" >&2',
          '  IFS= read -r response <&3',
          '  if [[ "$response" == "HTTP failure" ]]; then return 22; fi',
          '  printf "%s" "$response"',
          '}',
          'sleep() { :; }',
          validation.run,
        ].join('\n'),
        'validate-token-test',
        responses.join('\n'),
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, SONAR_TOKEN: 'fixture-token' },
      }
    );
    assert.ifError(result.error);
    return result;
  }

  it('recovers from unreadable validation evidence and a failed request', () => {
    const result = validateToken([
      '<html>service unavailable</html>',
      'HTTP failure',
      '{"valid":true}',
    ]);

    assert.equal(result.status, 0, result.stdout);
    assert.equal(result.stderr.match(/validation request/g)?.length, 3);
  });

  it('fails immediately when SonarCloud explicitly rejects the token', () => {
    const result = validateToken(['{"valid":false}', '{"valid":true}']);

    assert.equal(result.status, 1);
    assert.match(result.stdout, /SONAR_TOKEN is invalid or expired/);
    assert.equal(result.stderr.match(/validation request/g)?.length, 1);
  });

  it('stops retrying after three unusable responses', () => {
    const result = validateToken([
      '{}',
      '{"valid":"true"}',
      '{}',
      '{"valid":true}',
    ]);

    assert.equal(result.status, 1);
    assert.match(result.stdout, /could not confirm SONAR_TOKEN/);
    assert.equal(result.stderr.match(/validation request/g)?.length, 3);
  });
});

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
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';

import { normalizeDeliveryEvent } from '../../scripts/backlog-orchestrator/delivery-state-machine.mjs';
import { buildControlTestCommands } from '../../scripts/run-affected-tests.mjs';

const workflow = readFileSync(
  fileURLToPath(
    new URL('../workflows/production-continuity.yml', import.meta.url)
  ),
  'utf8'
);

it('fails each continuity module independently when its own coverage falls below the unchanged floors', () => {
  const commands = buildControlTestCommands().filter(([, args]) =>
    args.includes('.github/scripts/production-continuity.test.mjs')
  );
  const modules = ['production-continuity', 'production-continuity-arrival'];
  const covered = Array.from(
    { length: 300 },
    (_, n) => `export function covered${n}() { return ${n}; }`
  ).join('\n');
  const uncovered = `export function untested() {\n${Array.from({ length: 10 }, (_, n) => ` const value${n} = ${n};`).join('\n')}\nreturn 1;\n}`;
  const fixture = `import * as main from './production-continuity.mjs';
import * as arrival from './production-continuity-arrival.mjs';
import {it} from 'node:test';
it('exercise covered module',()=>{for(const module of [main,arrival]) for(const [name,fn] of Object.entries(module)) if(name.startsWith('covered')) fn();});`;
  for (const deficient of modules) {
    const root = mkdtempSync(join(tmpdir(), 'continuity-coverage-floor-'));
    try {
      const directory = join(root, '.github/scripts');
      mkdirSync(directory, { recursive: true });
      for (const module of modules)
        writeFileSync(
          join(directory, `${module}.mjs`),
          module === deficient ? uncovered : covered
        );
      for (const name of [
        'production-continuity',
        'production-continuity-arrival',
        'production-continuity-limits',
      ])
        writeFileSync(join(directory, `${name}.test.mjs`), fixture);
      const env = { ...process.env };
      // Give each generated CLI its own runner and coverage collection.
      delete env.NODE_TEST_CONTEXT;
      delete env.NODE_V8_COVERAGE;
      const results = commands.map(
        ([, args]) =>
          spawnSync(process.execPath, args, {
            cwd: root,
            env,
            encoding: 'utf8',
            timeout: 10_000,
          }).status
      );
      assert.deepEqual(
        results,
        deficient === modules[0] ? [1, 0] : [0, 1],
        `${deficient} must fail even while its neighbor is fully covered`
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

function assertRuntimePinned(source) {
  const { jobs } = load(source);
  for (const name of ['observe', 'remediation']) {
    const { steps } = jobs[name];
    const checkout = steps.findIndex(step =>
      step.uses?.startsWith('actions/checkout@')
    );
    const prime = steps.findIndex(
      step => step.uses === './.github/actions/prime-node-toolcache'
    );
    const setup = steps.findIndex(
      step =>
        step.uses?.startsWith('actions/setup-node@') &&
        step.with?.['node-version-file'] === '.nvmrc'
    );
    const firstNode = steps.findIndex(step => /\bnode\s/.test(step.run ?? ''));
    assert.ok(
      checkout >= 0 && checkout < prime && prime < setup && setup < firstNode,
      `${name} must prime and select pinned Node before executing policy code`
    );
  }
}

it('selects the TypeScript-capable repository Node before both continuity entrypoints', () => {
  assertRuntimePinned(workflow);
});

it('rejects missing, late or unprimed Node setup in either workflow job', () => {
  for (const name of ['observe', 'remediation']) {
    for (const mutation of ['missing', 'late', 'unprimed']) {
      const policy = load(workflow);
      const steps = policy.jobs[name].steps;
      const index = steps.findIndex(step =>
        step.uses?.startsWith('actions/setup-node@')
      );
      if (mutation === 'missing') steps.splice(index, 1);
      if (mutation === 'late') steps.push(...steps.splice(index, 1));
      if (mutation === 'unprimed')
        steps.splice(
          steps.findIndex(
            step => step.uses === './.github/actions/prime-node-toolcache'
          ),
          1
        );
      assert.throws(
        () => assertRuntimePinned(JSON.stringify(policy)),
        new RegExp(name)
      );
    }
  }
});

it('loads the real remediation entrypoint with the selected repository runtime', () => {
  const child = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./production-continuity.mjs', import.meta.url)),
      '--remediation-conclusion',
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        OBSERVE_RESULT: 'success',
        OBSERVE_STATUS: 'healthy',
      },
      timeout: 10_000,
    }
  );
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout.trim(), 'success');
});

it('accepts production deployment and page events without checking out deployment code', () => {
  const { on, jobs, concurrency } = load(workflow);
  const release = load(
    readFileSync(
      new URL(
        '../workflows/production-continuity-release.yml',
        import.meta.url
      ),
      'utf8'
    )
  );
  assert.ok('deployment_status' in release.on);
  assert.equal(
    release.jobs.continuity.uses,
    './.github/workflows/production-continuity.yml'
  );
  assert.ok('workflow_call' in on);
  assert.ok(
    Object.values(release.permissions).every(scope => scope === 'read')
  );
  assert.deepEqual(on.repository_dispatch.types, [
    'clock_production_continuity',
    'production_liveness_page',
  ]);
  const { environment } = JSON.parse(
    readFileSync(
      new URL('../production-environment-secrets.json', import.meta.url),
      'utf8'
    )
  );
  assert.ok(
    jobs['prod-pause'].if.includes(`deployment.environment == '${environment}'`)
  );
  assert.ok(
    concurrency.group.includes(`deployment.environment != '${environment}'`)
  );
  for (const id of [
    'observe',
    'founder-alert',
    'agent-ingress',
    'remediation',
  ]) {
    const checkout = jobs[id].steps.find(step =>
      step.uses?.startsWith('actions/checkout@')
    );
    assert.equal(checkout.with.ref, 'main');
  }
});

it('keeps the external guard bounded, ordered, deduplicated, and credential-free', () => {
  for (const required of [
    /cron: '\*\/5 \* \* \* \*'/,
    /production-continuity\.mjs/,
    /cancel-in-progress: false/,
    /Slack acknowledged the production incident alert/,
    /failure: \$failure/,
    /INGRESS_FAILURE:-provider-unavailable/,
    /agent_ingress_failure/,
    /delivery-state-machine\.mjs/,
    /productionMutation: "none"/,
    /Deduplicate acknowledged alert transport/,
    /production-continuity-dedupe\.mjs/,
    /steps\.dedupe\.outputs\.should_notify == 'true'/,
    /production-continuity-checkin\.mjs/,
    /--status=in_progress/,
    /steps\.probe\.outcome == 'success'/,
    /steps\.observation_receipt\.outcome == 'success'/,
    /steps\.observation_summary\.outcome == 'success'/,
    /--check-in-id="\$CHECK_IN_ID"/,
    /secrets\.SENTRY_DSN/,
    /contents: read/,
  ])
    assert.match(workflow, required);
  assert.ok(
    workflow.indexOf('founder-alert:') < workflow.indexOf('preserve-incident:')
  );
  assert.ok(
    workflow.indexOf('agent-ingress:') < workflow.indexOf('preserve-incident:')
  );
  assert.doesNotMatch(workflow, /VERCEL_TOKEN|\/pause|\/resume|Spend Amount/);
  assert.doesNotMatch(workflow, /SENTRY_AUTH_TOKEN/);
  assert.doesNotMatch(workflow, /budgetAmountUsd|approvedEmergencyCeilingUsd/);
  assert.doesNotMatch(workflow, /contents: write|actions: write/);
});

it('keeps production drift blocker receipts report-only with read-only permissions', () => {
  assert.match(workflow, /Record report-only production blocker receipt/);
  const policy = load(workflow);
  assert.equal(
    policy.jobs['dedupe-drift-blocker'].concurrency.group,
    'production-drift-blocker-state'
  );
  assert.equal(
    policy.jobs['dedupe-drift-blocker'].concurrency['cancel-in-progress'],
    false
  );
  assert.equal(policy.jobs['dedupe-drift-blocker'].permissions.actions, 'read');
  assert.ok(
    policy.jobs['dedupe-drift-blocker'].steps.some(step =>
      step.uses?.startsWith('actions/upload-artifact@')
    )
  );
});

it('uses an event accepted by the real provider-recovery ingress', () => {
  const event = normalizeDeliveryEvent({
    client_payload: {
      delivery_key: 'production-continuity:summer-production:deployment-paused',
      repository: 'JovieInc/Jovie',
      source: 'production-continuity-guard',
      event: 'production-continuity-unavailable',
      failure: 'provider-unavailable',
      evidence: {
        affectedTargets: ['summer-production'],
        incidentClasses: ['deployment-paused'],
        productionMutation: 'none',
      },
    },
  });
  assert.equal(event.failure, 'provider-unavailable');
  assert.equal(
    event.deliveryKey,
    'production-continuity:summer-production:deployment-paused'
  );
  assert.deepEqual(event.evidence.affectedTargets, ['summer-production']);
  assert.equal(event.evidence.productionMutation, 'none');
});

it('routes provider classes as provider-unavailable and stale production as production-controller-failed', async () => {
  const { readFileSync: read } = await import('node:fs');
  const probe = read(
    fileURLToPath(new URL('./production-continuity.mjs', import.meta.url)),
    'utf8'
  );
  assert.match(probe, /'provider-unavailable'/);
  assert.match(probe, /'production-controller-failed'/);
});

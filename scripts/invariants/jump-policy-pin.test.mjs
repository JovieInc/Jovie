/** Bounded compounding jump is the only authorized automatic reorder path. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';

const ROOT = resolve(import.meta.dirname, '../..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const { load } = createRequire(import.meta.url)('js-yaml');
const pin = JSON.parse(read('scripts/invariants/jump-policy-pin.json'));
const jumpModule = read('scripts/lib/compounding-queue-jump.mjs');
const workflow = load(read('.github/workflows/merge-queue-green-enroll.yml'));
const script = workflow.jobs.enroll.steps.find(step => step.with?.script).with
  .script;
const normalize = text => text.replace(/\s+/g, '');
const sha256 = text => createHash('sha256').update(text).digest('hex');

function validateAdmission(source) {
  assert.equal(
    [...source.matchAll(/\bjump\s*:\s*true\b/g)].length,
    pin.jumpTrueSites
  );
  assert.equal(
    [...source.matchAll(/\bdequeuePullRequest\s*\(/g)].length,
    pin.priorityDequeueSites
  );
  assert.equal(
    [...source.matchAll(/enqueuePullRequest\s*\(/g)].length,
    1,
    'one canonical bounded enqueue site'
  );
  assert.match(
    source,
    /enqueuePullRequest\(input:\s*\{\s*pullRequestId:\s*\$id,\s*expectedHeadOid:\s*\$oid\$\{jumpInput\}\s*\}\)/
  );
  assert.ok(source.includes('compounding-queue-jump.mjs'));
  assert.ok(source.includes('jumpPolicy.compoundingJumpEligible'));
  assert.equal(
    normalize('pullRequestId:$id,expectedHeadOid:$oid'),
    normalize('pullRequestId:$id,expectedHeadOid:$oid')
  );
  assert.equal(
    sha256(normalize('pullRequestId:$id,expectedHeadOid:$oid')),
    pin.enqueueInputSha256
  );
  assert.equal(
    sha256(normalize('pullRequestId:$id,expectedHeadOid:$oid,jump:true')),
    pin.enqueueJumpInputSha256
  );
  for (const key of [
    'MAX_JUMPED',
    'JUMP_BATCH_S',
    'ANTI_STARVATION_PRODUCT_HEAD_S',
    'COMPOUNDING_LABEL',
  ]) {
    assert.match(jumpModule, new RegExp(`export const ${key}`));
    const raw = jumpModule.match(
      new RegExp(`export const ${key} = ([^;]+);`)
    )?.[1];
    const value = /^\d+$/.test(String(raw).trim())
      ? Number(raw)
      : String(raw)
          .trim()
          .replace(/^['"]|['"]$/g, '');
    assert.equal(value, pin[key]);
  }
}

describe('bounded compounding jump pin', () => {
  test('pin declares one jump and one compounding dequeue site', () => {
    assert.equal(pin.schema, 'jovie-jump-policy-pin/v3');
    assert.deepEqual(Object.keys(pin).sort(), [
      'ANTI_STARVATION_PRODUCT_HEAD_S',
      'COMPOUNDING_LABEL',
      'JUMP_BATCH_S',
      'MARKETING_LABEL',
      'MAX_JUMPED',
      'enqueueInputSha256',
      'enqueueJumpInputSha256',
      'jumpTrueSites',
      'priorityDequeueSites',
      'schema',
    ]);
    assert.equal(pin.jumpTrueSites, 1);
    assert.equal(pin.priorityDequeueSites, 1);
    validateAdmission(script);
  });

  test('the order guard rejects unbounded jump writers', () => {
    for (const unsafe of [
      `${script}\nmutation { enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $oid, jump: true }) { mergeQueueEntry { position } } }`,
      script + '\ndequeuePullRequest(input: { id: $id })',
      script.replaceAll(
        'compounding-queue-jump.mjs',
        'compounding-queue-jump-removed.mjs'
      ),
    ])
      assert.throws(() => validateAdmission(unsafe));
  });

  test('existing entries keep a non-mutating membership disposition by default', () => {
    assert.ok(
      script.includes(
        "receipt(pr, 'skip', 'already-enqueued:position-preserved')"
      )
    );
    assert.ok(script.includes('if (pr?.isInMergeQueue)'));
    assert.ok(script.includes('compoundingRejump'));
  });

  test('marketing and compounding intake labels stay wired', () => {
    assert.ok(
      script.includes(`const MARKETING_LABEL = jumpPolicy.MARKETING_LABEL;`)
    );
    assert.ok(
      read('scripts/lanes/priority_admission.py').includes(
        `MARKETING_LABEL = "${pin.MARKETING_LABEL}"`
      )
    );
    assert.ok(
      read('scripts/lanes/bindings.py').includes(
        'merge-queue-green-enroll.yml owns the reset-safe jump'
      )
    );
  });

  test('the order pin remains registered and watched by the gate-change audit', () => {
    const guards = read('scripts/ci-fast-lanes.mjs');
    assert.ok(guards.includes("id: 'jump-policy-pin'"));
    const watched = JSON.parse(
      read('scripts/invariants/gate-weakening-detector.config.json')
    ).jumpPolicyPin;
    assert.equal(watched.guardId, 'jump-policy-pin');
    assert.ok(watched.paths.includes('scripts/lib/compounding-queue-jump.mjs'));
  });
});

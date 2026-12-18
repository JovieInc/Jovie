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
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { evaluate } from './check.mjs';
import { checkEvalRoot } from './check-eval-fixture.test-support.mjs';
import {
  normalizeSectionLinks,
  proveAgentsSplit,
  splitTopLevelSections,
} from './prove-agents-split.mjs';

const proveScript = fileURLToPath(
  new URL('./prove-agents-split.mjs', import.meta.url)
);

function seedSplitFixture(dir) {
  mkdirSync(resolve(dir, 'docs/agents'), { recursive: true });
  mkdirSync(resolve(dir, 'scripts/agent-context'), { recursive: true });
  const manifest = JSON.parse(
    readFileSync(
      resolve(
        checkEvalRoot,
        'scripts/agent-context/agents-split-manifest.json'
      ),
      'utf8'
    )
  );
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-split-manifest.json'),
    readFileSync(
      resolve(checkEvalRoot, 'scripts/agent-context/agents-split-manifest.json')
    )
  );
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-sections.json'),
    readFileSync(
      resolve(checkEvalRoot, 'scripts/agent-context/agents-sections.json')
    )
  );
  writeFileSync(
    resolve(dir, 'AGENTS.md'),
    readFileSync(resolve(checkEvalRoot, 'AGENTS.md'))
  );
  for (const shard of Object.keys(manifest)) {
    if (shard === 'AGENTS.md') continue;
    mkdirSync(resolve(dir, dirname(shard)), { recursive: true });
    writeFileSync(
      resolve(dir, shard),
      readFileSync(resolve(checkEvalRoot, shard))
    );
  }
}

test('repository instruction gate includes agents split proof', () => {
  const result = evaluate(checkEvalRoot);
  assert.deepEqual(result.errors, []);
  assert.equal(result.proof?.ok, true);
  assert.ok(result.sizes['CLAUDE.md'] <= 6000);
});

test('verbatim agents split proof covers every baseline heading', () => {
  const proof = proveAgentsSplit(checkEvalRoot);
  assert.equal(proof.ok, true, proof.errors.join('; '));
  const baseline = JSON.parse(
    readFileSync(
      resolve(checkEvalRoot, 'scripts/agent-context/agents-sections.json'),
      'utf8'
    )
  );
  assert.equal(proof.sections, baseline.length);
});

test('proveAgentsSplit reports missing baseline and shards', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'agents-split-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(proveAgentsSplit(dir).errors, [
    'missing scripts/agent-context/agents-sections.json',
  ]);
  mkdirSync(resolve(dir, 'scripts/agent-context'), { recursive: true });
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-sections.json'),
    '[]\n'
  );
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-split-manifest.json'),
    JSON.stringify({ 'docs/agents/missing.md': ['## Execute the task'] })
  );
  const result = proveAgentsSplit(dir);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.includes('missing shard')));
});

test('proveAgentsSplit catches section drift and baseline gaps', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'agents-split-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  seedSplitFixture(dir);
  writeFileSync(
    resolve(dir, 'docs/agents/workflow.md'),
    '## Execute the task\n\nchanged\n## Tools and workflow\n\nok\n'
  );
  const drift = proveAgentsSplit(dir);
  assert.equal(drift.ok, false);
  assert.ok(drift.errors.some(e => e.includes('content changed')));

  seedSplitFixture(dir);
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-split-manifest.json'),
    JSON.stringify({
      'docs/agents/a.md': ['## Execute the task'],
      'docs/agents/b.md': ['## Execute the task'],
    })
  );
  writeFileSync(
    resolve(dir, 'docs/agents/a.md'),
    readFileSync(resolve(checkEvalRoot, 'docs/agents/workflow.md'))
  );
  writeFileSync(
    resolve(dir, 'docs/agents/b.md'),
    '## Execute the task\n\ndup\n'
  );
  const duplicate = proveAgentsSplit(dir);
  assert.ok(duplicate.errors.some(e => e.includes('duplicate section')));

  seedSplitFixture(dir);
  const baseline = JSON.parse(
    readFileSync(
      resolve(checkEvalRoot, 'scripts/agent-context/agents-sections.json'),
      'utf8'
    )
  );
  baseline.push({
    heading: '## Ghost',
    sha256: '00',
    shard: 'docs/agents/x.md',
  });
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-sections.json'),
    `${JSON.stringify(baseline, null, 2)}\n`
  );
  const missing = proveAgentsSplit(dir);
  assert.ok(missing.errors.some(e => e.includes('baseline section missing')));
});

test('normalizeSectionLinks and splitTopLevelSections helpers', () => {
  const text = '# Intro\n\n## One\n\n[link](a)\n\n## Two\n\nx\n';
  assert.equal(normalizeSectionLinks(' [x](path) '), '[x](link)');
  const sections = splitTopLevelSections(text);
  assert.equal(sections.size, 2);
  assert.ok(sections.get('## One')?.includes('[link](a)'));
});

test('proveAgentsSplit CLI exits non-zero on failure', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'agents-split-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(resolve(dir, 'scripts/agent-context'), { recursive: true });
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-sections.json'),
    '[]\n'
  );
  writeFileSync(
    resolve(dir, 'scripts/agent-context/agents-split-manifest.json'),
    '{}'
  );
  seedSplitFixture(dir);
  writeFileSync(
    resolve(dir, 'docs/agents/workflow.md'),
    '## Execute the task\n\nbroken\n## Tools and workflow\n\nbroken\n'
  );
  const fail = spawnSync(process.execPath, [proveScript], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /::error::/);
  const green = spawnSync(process.execPath, [proveScript], {
    cwd: checkEvalRoot,
    encoding: 'utf8',
  });
  assert.equal(green.status, 0);
  assert.match(green.stdout, /"ok": true/);
});

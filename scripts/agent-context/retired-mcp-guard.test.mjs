import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { seedAgentContextSplit } from '../lib/__tests__/fixtures/seed-agent-context-split.mjs';
import {
  BANNED_INSTRUCTION_PHRASES,
  evaluateRetiredMcpGuard,
  RETIRED_MCP_NAMES,
  scanInstructionText,
  scanMcpConfigText,
} from './retired-mcp-guard.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

test('clean production instruction tree passes', () => {
  const result = evaluateRetiredMcpGuard(repoRoot);
  assert.equal(result.ok, true, JSON.stringify(result.hits, null, 2));
});

test('each retired MCP name is rejected in instruction text', () => {
  for (const name of RETIRED_MCP_NAMES) {
    const hits = scanInstructionText(
      'AGENTS.md',
      `Use the ${name} MCP here.\n`
    );
    assert.ok(
      hits.some(hit => hit.rule === `retired-mcp:${name}`),
      name
    );
  }
});

test('banned agent-mode phrases are rejected', () => {
  for (const sample of [
    'Pen is required before shipping UI.',
    'Use Composer Fast for this task.',
    'Turn on Auto mode for codegen.',
  ]) {
    const hits = scanInstructionText('AGENTS.md', `${sample}\n`);
    assert.ok(hits.length > 0, sample);
  }
  assert.equal(
    BANNED_INSTRUCTION_PHRASES.length >= 3,
    true,
    'phrase inventory should stay stable'
  );
});

test('MCP config server keys cannot name retired providers', () => {
  const hits = scanMcpConfigText(
    '.mcp.json',
    JSON.stringify(
      {
        mcpServers: {
          hyperagent: { url: 'https://example.com/mcp', type: 'http' },
          ok: { args: ['https://clerk.example/mcp'] },
        },
      },
      null,
      2
    )
  );
  assert.ok(hits.some(hit => hit.rule === 'retired-mcp:hyperagent'));
  assert.ok(hits.some(hit => hit.rule === 'retired-mcp:clerk'));
});

test('invalid MCP config JSON is reported', () => {
  const hits = scanMcpConfigText('.mcp.json', '{ not json');
  assert.deepEqual(hits, [
    {
      file: '.mcp.json',
      rule: 'mcp-config-parse',
      match: 'invalid JSON',
      line: 1,
    },
  ]);
});

test('fixture tree with a violation fails closed', t => {
  const dir = mkdtempSync(join(tmpdir(), 'retired-mcp-guard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'docs/agents'), { recursive: true });
  mkdirSync(join(dir, '.cursor/rules'), { recursive: true });
  seedAgentContextSplit(dir);
  writeFileSync(join(dir, 'AGENTS.md'), '# ok\n');
  writeFileSync(join(dir, 'CLAUDE.md'), '# ok\n');
  writeFileSync(join(dir, '.mcp.json'), '{"mcpServers":{}}\n');
  writeFileSync(
    join(dir, 'docs/agents/workflow.md'),
    '# Workflow\n\nDo not use hyperagent.\n'
  );
  const result = evaluateRetiredMcpGuard(dir);
  assert.equal(result.ok, false);
  assert.ok(
    result.hits.some(
      hit =>
        hit.file === 'docs/agents/workflow.md' &&
        hit.rule === 'retired-mcp:hyperagent'
    )
  );
});

test('cursor rule files and deduped hits are evaluated', t => {
  const dir = mkdtempSync(join(tmpdir(), 'retired-mcp-guard-cursor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.cursor/rules'), { recursive: true });
  writeFileSync(
    join(dir, '.cursor/rules/extra.mdc'),
    'hyperagent hyperagent\n'
  );
  const result = evaluateRetiredMcpGuard(dir);
  assert.equal(result.ok, false);
  assert.equal(
    result.hits.filter(hit => hit.rule === 'retired-mcp:hyperagent').length,
    1
  );
});

test('CLI emits machine-readable output', t => {
  const dir = mkdtempSync(join(tmpdir(), 'retired-mcp-guard-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'AGENTS.md'), 'hyperagent\n');
  const script = resolve(
    repoRoot,
    'scripts/agent-context/retired-mcp-guard.mjs'
  );
  const run = spawnSync(process.execPath, [script], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /retired-mcp:hyperagent/);
  assert.equal(JSON.parse(run.stdout).ok, false);
});

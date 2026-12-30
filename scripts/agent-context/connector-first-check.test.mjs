import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cliScanPathArguments,
  resolveScanPathList,
  scanFileText,
} from './connector-first-check.mjs';
import { loadServiceConnectorRegistry } from './service-connectors.mjs';
import { validateServiceConnectors } from './validate-service-connectors.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = name =>
  readFileSync(resolve(here, 'fixtures/connector-first', name), 'utf8');

test('registry validates against catalog snapshot', () => {
  const repo = resolve(here, '../..');
  const result = validateServiceConnectors(repo);
  assert.equal(result.ok, true, result.errors.join('\n'));
});

test('YC browser apply prose is a positive finding', () => {
  const { services } = loadServiceConnectorRegistry(resolve(here, '../..'));
  const hits = scanFileText(
    'docs/runbooks/yc-apply.md',
    fixture('yc-browser-positive.md'),
    { services }
  );
  assert.ok(
    hits.some(h => h.service === 'y-combinator' && h.class === 'vendor-url'),
    hits.map(h => `${h.class}/${h.service}`).join(', ')
  );
});

test('QA signed-out Playwright step is carved out', () => {
  const { services } = loadServiceConnectorRegistry(resolve(here, '../..'));
  const hits = scanFileText(
    '.claude/skills/qa/SKILL.md',
    fixture('qa-playwright-negative.md'),
    { services }
  );
  assert.equal(
    hits.filter(h => h.class === 'browser-automation').length,
    0,
    hits.map(h => h.match).join(', ')
  );
});

test('fleet CreateAgent vendor relay is flagged', () => {
  const { services } = loadServiceConnectorRegistry(resolve(here, '../..'));
  const hits = scanFileText(
    'docs/agents/workflow.md',
    fixture('fleet-createagent-negative.md'),
    { services }
  );
  assert.ok(
    hits.some(h => h.class === 'agent-relay' && h.service === 'linear'),
    hits.map(h => `${h.class}/${h.service}`).join(', ')
  );
});

test('CLI scan paths include root instruction files', () => {
  assert.deepEqual(cliScanPathArguments(['AGENTS.md', 'scripts/x.mjs']), [
    'AGENTS.md',
    'scripts/x.mjs',
  ]);
});

test('CLI scan paths ignore --out and non-scannable files', () => {
  assert.deepEqual(
    cliScanPathArguments([
      'package.json',
      '--out',
      '/tmp/out.jsonl',
      'docs/agents/workflow.md',
    ]),
    ['docs/agents/workflow.md']
  );
});

test('resolveScanPathList returns empty array when only non-scannable paths given', () => {
  assert.deepEqual(resolveScanPathList(['package.json'], false), []);
});

test('official MCP path in same section suppresses browser bypass', () => {
  const { services } = loadServiceConnectorRegistry(resolve(here, '../..'));
  const text = `## Y Combinator

Use GetDynamicTools for namespace Y-combinator before any work.
Playwright is banned for apply flows.
`;
  const hits = scanFileText('docs/agents/yc.md', text, { services });
  assert.equal(hits.length, 0, hits.map(h => h.match).join(', '));
});

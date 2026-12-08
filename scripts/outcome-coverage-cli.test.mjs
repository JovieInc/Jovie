import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CHAT_TOOLS_PATH,
  INVENTORY_PATH,
  main,
  REGISTRY_PATH,
  SCHEMA,
} from './outcome-coverage.mjs';

const coveredRegistry = () => ({
  schema: SCHEMA,
  actions: [
    {
      id: 'links',
      entryPoints: ['app/api/links/route.ts#POST'],
      chatTools: ['proposeSocialLink'],
      checks: [
        {
          file: 'tests/links.spec.ts',
          test: 'adds a link and reads it back',
          runs: 'prod-postdeploy',
        },
      ],
    },
    {
      id: 'chat-merch',
      chatTools: ['createMerch'],
      checks: [
        {
          file: 'tests/merch.spec.ts',
          test: 'creates merch options in db',
          runs: 'merge',
          covers: ['createMerch'],
        },
      ],
    },
  ],
});

const files = {
  'app/api/links/route.ts':
    'export async function POST() {}\nexport const PUT = handler;',
  'tests/links.spec.ts': "test('adds a link and reads it back', () => {})",
  'tests/merch.spec.ts': "test('creates merch options in db', () => {})",
};

describe('outcome-coverage CLI fail-closed scoreboard', () => {
  const validFiles = {
    ...files,
    [REGISTRY_PATH]: JSON.stringify(coveredRegistry()),
    [CHAT_TOOLS_PATH]:
      "export const CHAT_ROUTE_TOOL_IDS = ['proposeSocialLink', 'createMerch'] as const;",
    [INVENTORY_PATH]: JSON.stringify({
      inventory: [
        {
          source: 'app/api/links/route.ts',
          kind: 'handler',
          surface: 'profile-links',
          methods: ['POST'],
        },
      ],
    }),
  };

  it('fails closed when artist-launch-inventory.json is missing', () => {
    const errors = [];
    const code = main(['--check'], {
      readFile: file =>
        file === INVENTORY_PATH ? null : (validFiles[file] ?? null),
      resolveBaseFn: () => ({ sha: 'base', mergeBase: true }),
      readAtBaseFn: () => coveredRegistry(),
      changedFilesFn: () => [],
      env: {},
      log: () => {},
      warn: () => {},
      error: line => errors.push(line),
    });
    assert.equal(code, 1);
    assert.match(errors.join('\n'), /artist-launch-inventory\.json is missing/);
  });

  it('fails closed when chat-tool-inventory.ts is missing', () => {
    const errors = [];
    const code = main(['--check'], {
      readFile: file =>
        file === CHAT_TOOLS_PATH ? null : (validFiles[file] ?? null),
      resolveBaseFn: () => ({ sha: 'base', mergeBase: true }),
      readAtBaseFn: () => coveredRegistry(),
      changedFilesFn: () => [],
      env: {},
      log: () => {},
      warn: () => {},
      error: line => errors.push(line),
    });
    assert.equal(code, 1);
    assert.match(errors.join('\n'), /chat-tool-inventory\.ts is missing/);
  });

  it('fails closed in CI when base registry cannot be resolved', () => {
    const errors = [];
    const code = main(['--check'], {
      readFile: file => validFiles[file] ?? null,
      resolveBaseFn: () => null,
      readAtBaseFn: () => null,
      changedFilesFn: () => [],
      env: { CI: 'true', GITHUB_BASE_REF: 'main' },
      log: () => {},
      warn: () => {},
      error: line => errors.push(line),
    });
    assert.equal(code, 1);
    assert.match(
      errors.join('\n'),
      /missing base registry \(origin\/main\): cannot verify outcome-coverage ratchet/
    );
  });

  it('warns locally without base and fails with --require-base', () => {
    const warnings = [];
    const localCode = main(['--check'], {
      readFile: file => validFiles[file] ?? null,
      resolveBaseFn: () => null,
      readAtBaseFn: () => null,
      changedFilesFn: () => [],
      env: {},
      log: () => {},
      warn: line => warnings.push(line),
      error: () => {},
    });
    assert.equal(localCode, 0);
    assert.match(warnings.join('\n'), /ratchet was skipped locally/);

    const errors = [];
    const strictCode = main(['--check', '--require-base'], {
      readFile: file => validFiles[file] ?? null,
      resolveBaseFn: () => null,
      readAtBaseFn: () => null,
      changedFilesFn: () => [],
      env: {},
      log: () => {},
      warn: () => {},
      error: line => errors.push(line),
    });
    assert.equal(strictCode, 1);
    assert.match(errors.join('\n'), /missing base registry/);
  });
});

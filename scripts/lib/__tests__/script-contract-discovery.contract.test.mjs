import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  DERIVED_SCRIPT_CONTRACTS,
  SCRIPT_CONTRACT_NODE_TESTS,
  SCRIPT_CONTRACT_VITEST_TESTS,
} from '../../ci-fast-lanes.mjs';
import { companionChecklist } from '../preflight-changed.mjs';
import { selectScriptContracts } from '../script-contract-affected.mjs';
import { discoverScriptContracts } from '../test-file-dependencies.mjs';

it('discovers both runners, family members and source imports without a central edit', () => {
  const root = mkdtempSync(join(tmpdir(), 'script-contracts-'));
  const dir = 'scripts/lib/__tests__';
  const node = 'scripts/driver.contract.test.mjs';
  const vitest = `${dir}/policy-new.test.mjs`;
  const files = {
    [node]: "import test from 'node:test'; import './driver.mjs';",
    'scripts/driver.mjs': 'export {};',
    [`${dir}/script-contracts.json`]: '["policy-"]',
    [vitest]: "import { it } from 'vitest'; import '../../driver.mjs';",
    [`${dir}/dedicated.test.mjs`]: "import { it } from 'vitest';",
    'scripts/fixtures/ignored.contract.test.mjs':
      "import test from 'node:test';",
  };
  try {
    mkdirSync(join(root, dir), { recursive: true });
    mkdirSync(join(root, 'scripts/fixtures'));
    for (const [file, source] of Object.entries(files))
      writeFileSync(join(root, file), source);
    const catalog = discoverScriptContracts(root);
    expect(catalog.node).toEqual([node]);
    expect(catalog.vitest).toEqual([vitest]);
    expect(
      selectScriptContracts([`${dir}/script-contracts.json`], {
        ...catalog,
        root,
      }).vitest
    ).toEqual([vitest]);
    for (const derivedOnly of [true, false]) {
      expect(
        selectScriptContracts(['scripts/driver.mjs'], {
          ...catalog,
          root,
          derivedOnly,
        })
      ).toEqual({
        full: false,
        node: [node],
        vitest: [vitest],
      });
    }
    for (const filename of [node, vitest]) {
      const checklist = companionChecklist(
        [{ filename, status: 'added' }],
        path => files[path] ?? ''
      );
      expect(
        checklist.find(
          item => item.item === 'new scripts test wired into a CI lane'
        )?.done
      ).toBe(true);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('retains the inherited catalog edges', () => {
  const file =
    'scripts/lib/__tests__/script-contract-discovery.contract.test.mjs';
  expect(SCRIPT_CONTRACT_VITEST_TESTS).toContain(file);
  const selection = selectScriptContracts([
    'scripts/lib/__tests__/ci-structural-shards.test.mjs',
  ]);
  expect(selection.vitest).toContain(file);
});

it('ratchets hand-wired paths, including paths packed into space-separated groups', () => {
  for (const { catalog, derived, baseline } of [
    {
      catalog: SCRIPT_CONTRACT_NODE_TESTS,
      derived: DERIVED_SCRIPT_CONTRACTS.node,
      baseline: 360,
    },
    {
      catalog: SCRIPT_CONTRACT_VITEST_TESTS,
      derived: DERIVED_SCRIPT_CONTRACTS.vitest,
      baseline: 313,
    },
  ]) {
    const paths = catalog.flatMap(entry => entry.split(' '));
    for (const test of derived)
      expect(paths.filter(path => path === test)).toHaveLength(1);
    expect(paths.length - derived.length).toBeLessThanOrEqual(baseline);
  }
  const source = readFileSync(
    resolve(import.meta.dirname, '../../run-affected-tests.mjs'),
    'utf8'
  );
  expect(
    [...source.matchAll(/\bscripts\/[\w./-]+\.test\.mjs\b/gu)].length
  ).toBeLessThanOrEqual(228);
});

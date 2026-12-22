import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { checkChangedComponents } from '../../component-ship-gate.mjs';
import {
  acceptStoryReceipts,
  STORY_EVIDENCE_SCHEMA,
  storyReceiptProblem,
} from '../component-evidence.mjs';

import { RENDER_INPUT_SCHEMA } from '../component-render-inputs.mjs';

const hash = 'a'.repeat(64);
const renderInputs = {
  schema: RENDER_INPUT_SCHEMA,
  digest: hash,
  mode: 'storybook-full',
};
const receipt = (stories, extra = {}) => ({
  schema: STORY_EVIDENCE_SCHEMA,
  renderInputs,
  sourceHash: hash,
  status: 'pass',
  captured: stories.length,
  stories,
  ...extra,
});
const both = id => ({ id, themes: ['light', 'dark'] });

describe('component story evidence receipts', () => {
  it('accepts a pass only when every story was captured in light and dark', () => {
    assert.equal(
      storyReceiptProblem(
        receipt([both('button--default'), both('button--rtl')])
      ),
      null
    );
  });

  it('rejects the bare pass the certificate trusted before (no schema, no stories)', () => {
    assert.match(
      storyReceiptProblem({ sourceHash: hash, status: 'pass' }),
      /schema/
    );
  });

  it('rejects a single-theme capture, naming the story and theme', () => {
    const problem = storyReceiptProblem(
      receipt([
        both('button--default'),
        { id: 'button--rtl', themes: ['light'] },
      ])
    );
    assert.equal(problem, 'button--rtl not captured in dark');
  });

  it('rejects receipts with no stories, a bad hash or a captured count that lies', () => {
    assert.match(storyReceiptProblem(receipt([])), /no captured stories/);
    assert.match(
      storyReceiptProblem(receipt([both('a')], { sourceHash: 'abc' })),
      /sourceHash/
    );
    assert.match(
      storyReceiptProblem(receipt([both('a')], { captured: 3 })),
      /captured 3/
    );
    assert.match(
      storyReceiptProblem(receipt([{ themes: ['light', 'dark'] }])),
      /without an id/
    );
  });

  it('keeps failing receipts, keeps proven passes and reports the rest', () => {
    const { components, rejected } = acceptStoryReceipts({
      'packages/ui/atoms/a.tsx': receipt([both('a--default')]),
      'packages/ui/atoms/b.tsx': { sourceHash: hash, status: 'pass' },
      'packages/ui/atoms/c.tsx': {
        sourceHash: hash,
        status: 'fail',
        detail: 'contrast',
      },
      'packages/ui/atoms/d.tsx': { sourceHash: hash, status: 'skipped' },
    });
    assert.deepEqual(Object.keys(components).sort(), [
      'packages/ui/atoms/a.tsx',
      'packages/ui/atoms/c.tsx',
    ]);
    assert.deepEqual(
      rejected.map(r => r.path),
      ['packages/ui/atoms/b.tsx', 'packages/ui/atoms/d.tsx']
    );
  });
});

describe('coverage-via receipts in the changed-file gate (JOV-17853)', () => {
  const dir = 'apps/web/components/organisms';
  const source = `${dir}/Panel.lazy.tsx`;
  const test = `${dir}/Panel.lazy.test.tsx`;
  const story = `${dir}/Panel.lazy.stories.tsx`;
  const other = 'apps/web/lib/other.ts';
  const valid = [
    "import { render } from '@testing-library/react';",
    "import { LazyPanel } from './Panel.lazy';",
    "it('renders', () => render(<LazyPanel />));",
  ].join('\n');
  // The shape that reached the merge queue in #29455: imported through a helper.
  const invalid = [
    "import { render } from '@testing-library/react';",
    "const loadModule = async () => import('./Panel.lazy');",
    "it('renders', async () => {",
    '  const { LazyPanel } = await loadModule();',
    '  render(<LazyPanel />);',
    '});',
  ].join('\n');
  const roots = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true });
  });

  function receiptIssues(testSource, changed) {
    const root = mkdtempSync(join(tmpdir(), 'coverage-via-'));
    roots.push(root);
    const files = {
      [source]: `// @coverage-via ${test}\nexport function LazyPanel() { return <div />; }\n`,
      [story]:
        "import { LazyPanel } from './Panel.lazy';\nexport default { component: LazyPanel };\nexport const Default = { render: () => <LazyPanel /> };\n",
      ...(testSource === null ? {} : { [test]: testSource }),
    };
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), body);
    }
    const result = checkChangedComponents(changed, { repoRoot: root });
    assert.equal(result.ok, result.issues.length === 0);
    if (result.issues.length) assert.equal(result.applicable, true);
    return result.issues.map(issue => `${issue.path} ${issue.rule}`);
  }
  const failure = [`${source} coverage-via-invalid`];

  it('rejects an invalid receipt even with a test file beside the component', () => {
    assert.deepEqual(receiptIssues(invalid, [source, test, story]), failure);
    assert.deepEqual(receiptIssues(valid, [source, test, story]), []);
  });

  it('checks the receipt when only its test changed', () => {
    assert.deepEqual(receiptIssues(invalid, [test]), failure);
    assert.deepEqual(receiptIssues(valid, [test]), []);
  });

  it('rejects a receipt whose test was deleted or renamed away', () => {
    assert.deepEqual(receiptIssues(null, [other]), failure);
  });

  it('leaves receipts the diff did not touch to the whole-tree audit', () => {
    assert.deepEqual(receiptIssues(invalid, [other]), []);
  });
});

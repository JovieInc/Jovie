import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import {
  compile,
  LINT,
  main,
  OUTPUT,
  readRepo,
  renderLint,
} from './rulebook.mjs';

/** Read the repo with some files changed. @param {Record<string, (text: string) => string>} edits */
const withEdits = edits => file =>
  edits[file] ? edits[file](readRepo(file)) : readRepo(file);

/** Run the real check quietly. */
function check(read) {
  const { stdout, stderr } = process;
  const [out, err] = [stdout.write, stderr.write];
  stdout.write = stderr.write = () => true;
  try {
    return main([], { read });
  } finally {
    stdout.write = out;
    stderr.write = err;
  }
}

/** Lint one heading that renders on `lines` lines. */
function lintHeading(source, lines) {
  const printed = [];
  const nodes = [
    { id: 'page', type: 'frame', fill: '#000000', height: 900 },
    { id: 'section', type: 'frame', fill: '#000000', height: 600 },
    {
      id: 'title',
      type: 'text',
      content: 'Hello world',
      fontSize: 48,
      lineHeight: 1,
      fill: '#ffffff',
      height: 48 * lines,
    },
  ];
  vm.runInNewContext(`globalThis.ROOT = 'page';\n${source}`, {
    Get: (_id, visit) =>
      nodes.forEach((node, depth) =>
        visit(node, {
          depth,
          bounds: { x: 0, y: 0, width: 1440, height: node.height },
          skipChildren() {},
        })
      ),
    Print: line => printed.push(line),
  });
  return printed.join('\n');
}

test('the committed rulebook and Pen lint match their sources', () => {
  assert.equal(check(readRepo), 0);
});

const additions = {
  'docs/design-system/TASTE.md': text => `${text}\n33. A new taste rule.\n`,
  'canon/invariants.jsonl': text =>
    text.replace(
      '"invariants":[',
      '"invariants":[{"id":"new-rule","statement":"A new invariant."},'
    ),
  'DESIGN.md': text =>
    text.replace(
      '7. Ad/marketing scale',
      '7. A new lock.\n8. Ad/marketing scale'
    ),
  'docs/design-system/anti-slop-rules.json': text => {
    const doc = JSON.parse(text);
    doc.rules.push({ ...doc.rules[0], id: 'ASR-999' });
    return JSON.stringify(doc);
  },
  'docs/marketing/ART_DIRECTION_BIBLE.md': text =>
    text.replace(
      '## Public rules\n',
      '## Public rules\n\n1. A new public rule.\n'
    ),
  'docs/design-system/interface-rules.md': text =>
    `${text}\n| feel-new | new | review | A new interface rule. |\n`,
  'canon/design-refs/directions/one-light.json': text => {
    const doc = JSON.parse(text);
    doc.antiGoals.push('A new thing to avoid.');
    return JSON.stringify(doc);
  },
  'canon/design-rule-candidates.jsonl': text =>
    `${text.trimEnd()}\n{"id":"DRC-9999","statement":"A new candidate.","hierarchyLevel":"page","enforcementMode":"taste"}\n`,
};

for (const [file, edit] of Object.entries(additions))
  test(`a rule added to ${file} without a rulebook row fails`, () => {
    const read = withEdits({ [file]: edit });
    assert.equal(
      compile({ read }).rules.length,
      compile().rules.length + 1,
      'the new rule is picked up'
    );
    assert.equal(check(read), 1);
  });

test('a new DESIGN.md list section must be classified', () => {
  const read = withEdits({
    'DESIGN.md': text => `${text}\n## Brand New Rules\n\n1. Something.\n`,
  });
  assert.throws(() => compile({ read }), /Brand New Rules/);
});

test('a hand edit to the generated files fails', () => {
  for (const file of [OUTPUT, LINT])
    assert.equal(
      check(
        withEdits({ [file]: text => text.replace('TASTE-10', 'TASTE-11') })
      ),
      1
    );
});

test('a Pen check cannot cite a candidate or missing rule', () => {
  for (const id of ['DRC-0001', 'TASTE-99']) {
    const read = withEdits({
      'scripts/anti-slop/rulebook.config.json': text =>
        text.replace('"TASTE-10", "ASR-050"', `"${id}"`),
    });
    assert.throws(() => compile({ read }), new RegExp(id));
  }
});

test('deliberate red: a deterministic rule with no check cannot be added', () => {
  const file = 'docs/design-system/anti-slop-rules.json';
  const read = withEdits({
    [file]: text => {
      const doc = JSON.parse(text);
      const { enforcement } = doc.rules[0];
      doc.rules.push({
        ...doc.rules[0],
        id: 'ASR-999',
        enforcement: { ...enforcement, status: 'planned' },
      });
      return JSON.stringify(doc);
    },
  });
  assert.throws(() => compile({ read }), /ASR-999.*planted break/);
});

test('deliberate red: a painted rule nobody mapped, or a mapping with no rule, fails', () => {
  const read = withEdits({
    'scripts/anti-slop/rulebook.config.json': text =>
      text.replace('"bevel"', '"gone"'),
  });
  assert.throws(() => compile({ read }), /disagree on: bevel, gone/);
});

test('a broken frame fails because of its rulebook row', () => {
  const { penChecks } = compile();
  const source = readRepo(LINT);
  assert.match(lintHeading(source, 3), /H1\/H2 3 lines.*\[TASTE-10, ASR-050\]/);
  assert.equal(lintHeading(source, 2), 'pen-marketing-lint: clean');
  // Only the row changes, and the verdict follows it.
  const { headings } = penChecks;
  const loosened = {
    ...penChecks,
    headings: { ...headings, params: { ...headings.params, h2Lines: 3 } },
  };
  assert.equal(
    lintHeading(renderLint(source, loosened), 3),
    'pen-marketing-lint: clean'
  );
});

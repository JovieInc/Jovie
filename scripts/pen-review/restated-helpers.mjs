// @queue-drift-baseline {"baseline":"scripts/pen-review/restated-helpers.baseline.json","semantic":"combine-safe"}
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { restatesLabel } from './deletion.mjs';

function literal(node) {
  const value = node && ts.isJsxExpression(node) ? node.expression : node;
  if (value && ts.isStringLiteralLike(value)) return value.text;
  if (value && ts.isJsxText(value)) return value.text.trim();
}

export function scanHelpers(file, source) {
  const hits = [];
  if (!/helpText|helper|hint|description/i.test(source)) return hits;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  function check(label, helper, node) {
    if (label && helper && restatesLabel(label, helper)) {
      hits.push({
        key: JSON.stringify([file, label, helper]),
        line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      });
    }
  }
  function visit(node) {
    if (ts.isJsxAttributes(node)) {
      const props = new Map();
      for (const prop of node.properties) {
        if (ts.isJsxSpreadAttribute(prop)) props.clear();
        else props.set(prop.name.getText(tree), literal(prop.initializer));
      }
      for (const name of [
        'helperText',
        'helpText',
        'helper',
        'hint',
        'description',
      ]) {
        check(props.get('label'), props.get(name), node);
      }
    }
    if (ts.isJsxElement(node)) {
      const children = node.children.filter(ts.isJsxElement);
      const named = pattern =>
        children.filter(child =>
          pattern.test(child.openingElement.tagName.getText(tree))
        );
      const labels = named(/^(?:label|Label|FormLabel|FieldLabel)$/);
      const text = child =>
        child.children.length === 1 && literal(child.children[0]);
      if (labels.length === 1) {
        for (const helper of named(
          /^(?:FormDescription|FieldDescription|HelpText|HelperText|FieldHint)$/
        )) {
          check(text(labels[0]), text(helper), helper);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

export function regressions(hits, baseline) {
  const remaining = new Map(Object.entries(baseline));
  return hits.filter(({ key }) => {
    const count = remaining.get(key) ?? 0;
    if (!count) return true;
    remaining.set(key, count - 1);
    return false;
  });
}

if (import.meta.main) {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', 'apps/web/**/*.tsx', 'packages/ui/**/*.tsx'],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  ).split('\0');
  const hits = files
    .filter(
      file =>
        file &&
        !/\.(?:test|spec|stories)\.tsx$|\/(?:tests|__tests__)\//.test(file)
    )
    .flatMap(file => scanHelpers(file, readFileSync(file, 'utf8')));
  const baseline = JSON.parse(
    readFileSync(
      new URL('./restated-helpers.baseline.json', import.meta.url),
      'utf8'
    )
  );
  const added = regressions(hits, baseline);
  for (const { key, line } of added) {
    const [file, label, helper] = JSON.parse(key);
    console.error(
      `${file}:${line} Delete helper "${helper}": it repeats "${label}".`
    );
  }
  console.log(`Restated helpers: ${hits.length} total, ${added.length} new.`);
  if (added.length) process.exitCode = 1;
}

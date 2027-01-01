// @queue-drift-baseline {"baseline":"apps/web/tests/unit/design-system/menu-family.baseline.json","semantic":"combine-safe"}
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import ts from 'typescript';
import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../../../..');
const owner =
  /^(?:@radix-ui\/react-(?:context-menu|dropdown-menu|menubar|navigation-menu|select)|@headlessui\/react)(?:\/|$)/;
const paint =
  /(?:^|[\s:'"`!])(?:bg-|text-|font-|leading-|shadow|ring|outline-|border|rounded|backdrop-|opacity-|animate-|duration-|gap-|p[xysetblr]?-|min-h-|h-|divide-|tracking-|fill-|stroke-)[\w./()[\]%-]*/g;
type Counts = Record<string, number>;

function copies(file: string, source: string) {
  const counts: Counts = {};
  const add = (key: string) => {
    counts[key] = (counts[key] ?? 0) + 1;
  };
  if (file.endsWith('.css')) {
    if (!/menu|dropdown/i.test(source)) return counts;
    postcss.parse(source, { from: file }).walkRules(rule => {
      if (/menu|dropdown/i.test(rule.selector)) {
        add('css');
        rule.walkDecls(() => {
          add('declarations');
        });
      }
    });
    return counts;
  }
  if (
    !/@radix-ui|@headlessui|<select\b|\brole\s*=|(?:Content|Item)\b|radix-ui['"]/.test(
      source
    )
  )
    return counts;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (
      ts.isStringLiteral(node) &&
      (ts.isImportDeclaration(node.parent) ||
        ts.isExportDeclaration(node.parent) ||
        ts.isCallExpression(node.parent))
    ) {
      if (
        owner.test(node.text) ||
        (node.text === 'radix-ui' &&
          /Menu|Select/.test(node.parent.getText(tree)))
      )
        add('import');
    }
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = node.tagName.getText(tree);
      if (tag === 'select') add('select');
      for (const prop of node.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || !prop.initializer) continue;
        const name = prop.name.getText(tree);
        const value = prop.initializer.getText(tree);
        if (name === 'role' && /['"`](menu|listbox)['"`]/.test(value))
          add('role');
        if (name === 'className' && /(?:Content|Item)$/.test(tag)) {
          value.match(paint)?.forEach(() => {
            add('paint');
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return counts;
}

function scan() {
  const current: Record<string, Counts> = {};
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--',
      '*.tsx',
      '*.jsx',
      '*.ts',
      '*.js',
      '*.mjs',
      '*.css',
      ':!packages/ui/**',
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  for (const file of files.split('\0')) {
    if (
      !file ||
      /(?:^|\/)(?:tests?|__tests__|fixtures|node_modules)\/|\.(?:test|spec|d)\./.test(
        file
      )
    )
      continue;
    const result = copies(file, readFileSync(resolve(root, file), 'utf8'));
    if (Object.keys(result).length) current[file] = result;
  }
  return current;
}

// Pay down in the same change as the deletion. A reduction in one file or
// category never buys a new copy elsewhere. Keep sibling deletions mergeable.
const baselinePath =
  'apps/web/tests/unit/design-system/menu-family.baseline.json';
type Inventory = Record<string, Counts>;
const baseline: Inventory = JSON.parse(
  readFileSync(resolve(root, baselinePath), 'utf8')
);
function growth(actual: Inventory, ceiling: Inventory) {
  const violations: string[] = [];
  for (const [file, counts] of Object.entries(actual)) {
    for (const [kind, n] of Object.entries(counts)) {
      const limit = ceiling[file]?.[kind] ?? 0;
      if (n > limit) violations.push(`${file}: ${kind} ${n} > ${limit}`);
    }
  }
  return violations;
}

it('blocks new menu copies outside packages/ui and retires paid-down entries', () => {
  // Compare the manifest itself when the checkout includes the target ref.
  // The first PR introduces the file. Shallow checkouts still check the tree.
  const previous = spawnSync('git', ['show', `origin/main:${baselinePath}`], {
    cwd: root,
    encoding: 'utf8',
  });
  if (previous.status === 0)
    expect(growth(baseline, JSON.parse(previous.stdout))).toEqual([]);
  const actual = scan();
  expect(growth(actual, baseline)).toEqual([]);
  if (process.env.GITHUB_EVENT_NAME !== 'merge_group')
    expect(actual).toEqual(baseline);
}, 30000);

it('detects menu sources even inside multiline JSX, expressions and namespaced items', () => {
  const counts = copies(
    'copy.tsx',
    `import * as Menu from '@radix-ui/react-dropdown-menu';
 import {Select} from '@headlessui/react';
 const view=<section role={"menu"}><select/><div role='listbox'/>
 <Menu.Item className={cn('rounded-lg', selected && 'hover:bg-red-500')}/>
 <SelectContent
 className="shadow-lg w-24" /></section>;`
  );
  expect(counts).toEqual({ import: 2, role: 2, select: 1, paint: 3 });
  expect(copies('copy.css', '.thing-dropdown:hover { color: red; }')).toEqual({
    css: 1,
    declarations: 1,
  });
  expect(
    growth(
      { 'old.tsx': { paint: 2 }, 'new.tsx': { role: 1 } },
      { 'old.tsx': { paint: 1, role: 1 } }
    )
  ).toHaveLength(2);
});

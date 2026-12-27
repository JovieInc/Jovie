#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/entity-rail-ratchet.baseline.json","semantic":"combine-safe"}
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const baselinePath = new URL(
  './entity-rail-ratchet.baseline.json',
  import.meta.url
);
const folder = 'apps/web/components/molecules/drawer/';
const shells = new Set([
  'EntitySidebarShell',
  'EntityTabbedRail',
  'InspectorShell',
  'AdminDetailRail',
  'RightDrawer',
  'DrawerTabs',
]);
const help =
  'Use defineEntityRail. See https://github.com/JovieInc/Jovie/blob/main/docs/design-system/entity-rail.md';
export function scan(files, read) {
  const counts = {};
  function count(key) {
    counts[key] = (counts[key] ?? 0) + 1;
  }
  for (const file of files) {
    if (
      !/\.[jt]sx?$/.test(file) ||
      /\.(spec|test|stories)\.|\/(__tests__|tests|generated)\//.test(file)
    )
      continue;
    const source = read(file);
    if (
      !/EntitySidebarShell|EntityTabbedRail|InspectorShell|AdminDetailRail|RightDrawer|DrawerTabs|useRegisterRightPanel|['"]custom['"]|RailSection/.test(
        source
      )
    )
      continue;
    const tree = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true
    );
    const hooks = new Set(['useRegisterRightPanel']);
    const rails = new Set(['EntityRail']);
    const bindings = new Map();
    for (const s of tree.statements) {
      if (ts.isVariableStatement(s))
        for (const d of s.declarationList.declarations)
          if (d.initializer) bindings.set(d.name.getText(), d.initializer);
      if (!ts.isImportDeclaration(s)) continue;
      const names = s.importClause?.namedBindings;
      const imported = names && ts.isNamedImports(names) ? names.elements : [];
      if (
        !file.startsWith(folder) &&
        (shells.has(s.moduleSpecifier.text.split('/').at(-1)) ||
          imported.some(i => shells.has((i.propertyName ?? i.name).text)))
      )
        counts['shell:' + file] = 1;
      for (const i of imported) {
        if (i.propertyName?.text === 'useRegisterRightPanel')
          hooks.add(i.name.text);
        if (i.propertyName?.text === 'EntityRail') rails.add(i.name.text);
      }
    }
    function shared(node, seen = new Set()) {
      if (!node || seen.has(node)) return false;
      seen.add(node);
      if (ts.isIdentifier(node)) return shared(bindings.get(node.text), seen);
      if (ts.isParenthesizedExpression(node))
        return shared(node.expression, seen);
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node))
        return rails.has((node.openingElement ?? node).tagName.getText());
      if (ts.isCallExpression(node) && node.expression.getText() === 'useMemo')
        return shared(node.arguments[0]?.body, seen);
      if (ts.isConditionalExpression(node))
        return [node.whenTrue, node.whenFalse].every(
          n => n.kind === ts.SyntaxKind.NullKeyword || shared(n, new Set(seen))
        );
      return false;
    }
    function visit(n) {
      if (
        ts.isPropertyAssignment(n) &&
        n.name.getText().replaceAll(/['"]/g, '') === 'kind' &&
        n.initializer.text === 'custom'
      )
        count('custom:' + file);
      if (
        ts.isCallExpression(n) &&
        hooks.has(n.expression.getText().split('.').at(-1)) &&
        !shared(n.arguments[0])
      )
        count('panel:' + file);
      if (
        file === folder + 'entityRailDefinition.ts' &&
        ts.isPropertySignature(n) &&
        n.questionToken
      ) {
        let type = n.parent;
        while (
          type &&
          !ts.isTypeAliasDeclaration(type) &&
          !ts.isInterfaceDeclaration(type)
        )
          type = type.parent;
        const kind = n.parent.members
          .find(m => m.name?.getText() === 'kind')
          ?.type?.getText();
        for (const key of kind
          ? kind.replaceAll(/['"\s]/g, '').split('|')
          : ['base'])
          count('optional:' + type.name.text + ':' + key);
      }
      ts.forEachChild(n, visit);
    }
    visit(tree);
  }
  return counts;
}
export function compare(found, baseline) {
  return Object.entries(found).flatMap(([k, n]) =>
    n > (baseline[k] ?? 0)
      ? [k + ' grew to ' + n + ' from ' + (baseline[k] ?? 0) + '. ' + help]
      : []
  );
}
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      'apps/web',
      'packages',
    ],
    { cwd: root, maxBuffer: 1 << 26 }
  )
    .toString()
    .split('\0');
  const found = scan(files, file => readFileSync(resolve(root, file), 'utf8'));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const violations = compare(found, baseline);
  if (violations.length) {
    console.error(violations.join('\n'));
    process.exitCode = 1;
  } else if (process.argv.includes('--write'))
    writeFileSync(baselinePath, JSON.stringify(found, null, 2) + '\n');
  else console.log('Entity rail counts within baseline');
}

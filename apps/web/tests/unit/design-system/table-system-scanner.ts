import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const WEB_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const TABLE_OWNER = join('components', 'organisms', 'table') + sep;
const SCAN_DIRS = ['app', 'components', 'contexts', 'hooks', 'lib'];
const EXCLUDED_DIRS = new Set(['__mocks__', '__tests__', 'node_modules']);
const TABLE_ROLES = new Set(['table', 'grid', 'treegrid']);
const TABLE_HOOKS = new Set(['useReactTable', 'useLegacyTable', 'useTable']);

export type Violation =
  | 'rawTable'
  | 'tableHook'
  | 'customGrid'
  | 'rawRowHeight';
export type Counts = Record<string, number>;
export type Baseline = Record<Violation, Counts>;

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && !EXCLUDED_DIRS.has(entry.name)) {
      yield* sourceFiles(path);
    } else if (
      entry.isFile() &&
      /\.[cm]?[jt]sx?$/.test(entry.name) &&
      !/\.(test|spec|stories|d)\.[cm]?[jt]sx?$/.test(entry.name)
    ) {
      yield path;
    }
  }
}

export function inspectSource(file: string, source: string) {
  const violations = {
    rawTable: 0,
    tableHook: 0,
    customGrid: 0,
    rawRowHeight: 0,
  };
  // Most files contain no table constructs. Avoid parsing them during CI.
  if (
    !/<table|role\s*=|rowHeight|tanstack.table|useReactTable|useLegacyTable/.test(
      source
    )
  ) {
    return violations;
  }

  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(ast);
      if (tag === 'table') violations.rawTable++;
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || !attribute.initializer) continue;
        const name = attribute.name.getText(ast);
        const value = ts.isJsxExpression(attribute.initializer)
          ? attribute.initializer.expression
          : attribute.initializer;
        if (
          name === 'role' &&
          tag !== 'table' &&
          value &&
          ts.isStringLiteralLike(value) &&
          value.text.split(/\s+/).some(role => TABLE_ROLES.has(role))
        ) {
          violations.customGrid++;
        }
        if (
          name === 'rowHeight' &&
          /Table|DataGrid/.test(tag) &&
          value &&
          ts.isNumericLiteral(value)
        ) {
          violations.rawRowHeight++;
        }
      }
    }

    if (ts.isImportSpecifier(node) && !node.isTypeOnly) {
      const declaration = node.parent.parent.parent;
      if (
        ts.isImportDeclaration(declaration) &&
        !declaration.importClause?.isTypeOnly &&
        ts.isStringLiteral(declaration.moduleSpecifier) &&
        (declaration.moduleSpecifier.text === '@tanstack/react-table' ||
          declaration.moduleSpecifier.text === 'tanstack-table' ||
          declaration.moduleSpecifier.text.endsWith('/tanstack-table')) &&
        TABLE_HOOKS.has((node.propertyName ?? node.name).text)
      ) {
        violations.tableHook++;
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : callee.getText(ast);
      if (name === 'useReactTable' || name === 'useLegacyTable') {
        violations.tableHook++;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return violations;
}

export function scanTableSystem(): Baseline {
  const counts: Baseline = {
    rawTable: {},
    tableHook: {},
    customGrid: {},
    rawRowHeight: {},
  };
  for (const dir of SCAN_DIRS) {
    for (const file of sourceFiles(join(WEB_ROOT, dir))) {
      const path = relative(WEB_ROOT, file);
      if (path.startsWith(TABLE_OWNER)) continue;
      const violations = inspectSource(file, readFileSync(file, 'utf8'));
      for (const kind of Object.keys(counts) as Violation[]) {
        if (violations[kind]) {
          counts[kind][path.split(sep).join('/')] = violations[kind];
        }
      }
    }
  }
  return counts;
}

import { globSync, readFileSync } from 'node:fs';
import ts from 'typescript';

// Count each handler once. An inner callback's capture cannot account for
// an unrelated failure in the enclosing catch.
export function logOnlyHandlers(file, text) {
  if (!/\b(?:logger|console|writeServerLog)\b/.test(text)) return [];
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  if (
    src.statements.some(
      s => ts.isExpressionStatement(s) && s.expression.text === 'use client'
    )
  )
    return [];
  const rows = [];
  function inspect(body, kind) {
    let logged = false,
      captured = false;
    function visit(node) {
      if (ts.isFunctionLike(node) || ts.isCatchClause(node)) return;
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(src);
        if (
          /^(?:(?:logger|console)\.(?:warn|error)|writeServerLog)$/.test(name)
        )
          logged = true;
        if (
          /^(?:capture(?:CriticalError|Error|Warning|Exception|Message)|Sentry\.capture(?:Exception|Message))$/.test(
            name
          )
        )
          captured = true;
      }
      ts.forEachChild(node, visit);
    }
    visit(body);
    if (logged && !captured)
      rows.push({
        file,
        line: src.getLineAndCharacterOfPosition(body.getStart()).line + 1,
        kind,
      });
  }
  function walk(node) {
    if (ts.isCatchClause(node)) inspect(node.block, 'catch');
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'catch'
    ) {
      const handler = node.arguments[0];
      if (
        handler &&
        (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler))
      )
        inspect(handler.body, 'promise');
    }
    ts.forEachChild(node, walk);
  }
  walk(src);
  return rows;
}
export function scan() {
  const root = 'apps/web/';
  return globSync('{lib,app}/**/*.{ts,tsx}', { cwd: root })
    .filter(f => !/(?:\.(?:test|spec)\.|__tests__\/)/.test(f))
    .sort()
    .flatMap(f => logOnlyHandlers(f, readFileSync(root + f, 'utf8')));
}

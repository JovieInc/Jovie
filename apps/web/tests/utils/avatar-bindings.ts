import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Inspect the JSX at the call site. A rendered canvas intentionally exposes
// neither the person's ID nor the expression used to select it.
export function avatarBindings(file: string) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const bindings: string[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText() === 'seed' &&
      node.initializer &&
      ts.isJsxExpression(node.initializer)
    ) {
      bindings.push(
        node.initializer.expression?.getText().replace(/\s+/g, ' ') ?? ''
      );
    }
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText() === 'agent' &&
      !node.initializer
    )
      bindings.push('agent');
    if (
      ts.isStringLiteral(node) &&
      node.text.split(/\s+/).includes('group/muted')
    )
      bindings.push('group/muted');
    ts.forEachChild(node, visit);
  }
  visit(source);
  return bindings;
}

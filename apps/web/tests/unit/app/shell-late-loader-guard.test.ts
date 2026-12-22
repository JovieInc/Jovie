import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

/** Sidebar chrome that mounts after hydration, beside an already open page. */
function lateShellFiles(): string[] {
  const list = (dir: string, match: RegExp) =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
      .filter(
        file =>
          match.test(file) &&
          /\.tsx?$/.test(file) &&
          !/\.(test|stories)\.tsx?$/.test(file)
      )
      .map(file => join(dir, file));
  return [
    ...list('components/shell', /./),
    ...list('components/organisms', /^SidebarDock/),
  ].sort();
}

/**
 * next/dynamic only adds a Suspense boundary for `loading` or `ssr: false`.
 * Otherwise the component suspends the nearest boundary above it, which for
 * sidebar chrome is the whole shell.
 */
function unboundedLoaders(source: string): string[] {
  const file = ts.createSourceFile(
    'source.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'dynamic'
    ) {
      const options = node.arguments[1];
      const bounded =
        options !== undefined &&
        ts.isObjectLiteralExpression(options) &&
        options.properties.some(
          property =>
            property.name?.getText(file) === 'loading' ||
            /^ssr:\s*false$/.test(property.getText(file))
        );
      if (!bounded) {
        found.push(
          ts.isVariableDeclaration(node.parent)
            ? node.parent.name.getText(file)
            : node.getText(file)
        );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('late sidebar loaders', () => {
  it('flags a loader that has no boundary of its own', () => {
    expect(
      unboundedLoaders(`
        const Bare = dynamic(() => import('./A'));
        const Ssr = dynamic(() => import('./A'), { ssr: true });
        const Loading = dynamic(() => import('./A'), { loading: () => null });
        const Client = dynamic(() => import('./A'), { ssr: false });
      `)
    ).toEqual(['Bare', 'Ssr']);
  });

  it('never lets sidebar chrome suspend the open page', () => {
    const files = lateShellFiles();
    expect(files).toContain('components/shell/SidebarDock.tsx');

    const offenders = files.flatMap(file =>
      unboundedLoaders(readFileSync(join(ROOT, file), 'utf8')).map(
        name => `${file}: ${name}`
      )
    );
    expect(offenders).toEqual([]);
  });
});

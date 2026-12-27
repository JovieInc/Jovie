import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

// Follow rendered components and custom hooks by symbol. Importing a provider
// or returning it below a hook in the same component does not supply context.
function buildGuard(pages: string[], fixtures: Record<string, string> = {}) {
  const options: ts.CompilerOptions = {
    noLib: true,
    types: [],
    jsx: ts.JsxEmit.Preserve,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: ts.readConfigFile('tsconfig.json', ts.sys.readFile).config
      .compilerOptions.paths,
    baseUrl: process.cwd(),
  };
  const host = ts.createCompilerHost(options, true);
  const files = new Map(
    Object.entries(fixtures).map(([path, source]) => [resolve(path), source])
  );
  host.readFile = path => files.get(resolve(path)) ?? ts.sys.readFile(path);
  host.fileExists = path =>
    files.has(resolve(path)) ||
    (!path.includes('node_modules') && ts.sys.fileExists(path));
  host.directoryExists = path =>
    [...files.keys()].some(file => file.startsWith(resolve(path) + '/')) ||
    ts.sys.directoryExists(path);
  function entries(page: string) {
    const paths = [page];
    for (let dir = dirname(page); dir !== '.'; dir = dirname(dir)) {
      const layout = join(dir, 'layout.tsx');
      if (files.size ? files.has(resolve(layout)) : host.fileExists(layout))
        paths.unshift(layout);
    }
    return paths;
  }
  const program = ts.createProgram(pages.flatMap(entries), options, host);
  const checker = program.getTypeChecker();
  type Scope = { needs: boolean; provides: boolean };
  const cache = new Map<ts.Symbol, Map<string, Scope>>();
  function inspect(symbol?: ts.Symbol, props?: ts.JsxAttributes): Scope {
    const result = { needs: false, provides: false };
    if (!symbol) return result;
    const binding = symbol.declarations?.[0];
    if (
      binding &&
      ts.isImportSpecifier(binding) &&
      binding.parent.parent.parent.moduleSpecifier.getText().slice(1, -1) ===
        '@tanstack/react-query'
    ) {
      const name = (binding.propertyName ?? binding.name).text;
      return {
        needs: name.startsWith('use'),
        provides: name === 'QueryClientProvider',
      };
    }
    const target =
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    const declaration = target.valueDeclaration;
    if (!declaration) return result;
    const defaults =
      ts.isFunctionDeclaration(declaration) && declaration.parameters[0]?.name;
    const omitted = new Set<string>();
    if (props && defaults && ts.isObjectBindingPattern(defaults)) {
      for (const item of defaults.elements) {
        const name = item.name.getText();
        if (
          item.initializer?.kind === ts.SyntaxKind.FalseKeyword &&
          !props.properties.some(
            prop =>
              ts.isJsxSpreadAttribute(prop) || prop.name.getText() === name
          )
        )
          omitted.add(name);
      }
    }
    const key = [...omitted].join(',');
    const scopes = cache.get(target) ?? new Map<string, Scope>();
    const cached = scopes.get(key);
    if (cached) return cached;
    scopes.set(key, result);
    cache.set(target, scopes);
    function visit(node: ts.Node) {
      if (
        ts.isConditionalExpression(node) &&
        (node.condition.getText() === 'useContext(QueryClientContext)' ||
          omitted.has(node.condition.getText()))
      ) {
        visit(node.whenFalse);
        return;
      }
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = ts.isJsxElement(node) ? node.openingElement : node;
        const component = inspect(
          checker.getSymbolAtLocation(tag.tagName),
          tag.attributes
        );
        result.needs ||= component.needs;
        visit(tag.attributes);
        if (ts.isJsxElement(node)) {
          if (component.provides)
            result.provides ||= node.children.some(child => {
              if (/\bchildren\b/.test(child.getText())) return true;
              if (!ts.isJsxExpression(child) || !child.expression) return false;
              const value = checker.getSymbolAtLocation(
                child.expression
              )?.valueDeclaration;
              return (
                !!value &&
                ts.isVariableDeclaration(value) &&
                value.initializer?.getText() === 'children'
              );
            });
          else node.children.forEach(visit);
        }
        return;
      }
      if (ts.isCallExpression(node)) {
        const callee = checker.getSymbolAtLocation(node.expression);
        const binding = callee?.declarations?.[0];
        if (
          callee?.name.startsWith('wrap') &&
          node.arguments.some(arg => /\bchildren\b/.test(arg.getText()))
        ) {
          const wrapper = inspect(callee);
          result.provides ||= wrapper.provides;
          result.needs ||= wrapper.needs;
        }
        if (
          /^use[A-Z]/.test(callee?.name ?? '') ||
          (binding &&
            ts.isImportSpecifier(binding) &&
            binding.propertyName?.text.startsWith('use'))
        )
          result.needs ||= inspect(callee).needs;
      }
      ts.forEachChild(node, visit);
    }
    visit(declaration);
    return result;
  }
  return (page: string) => {
    for (const path of entries(page)) {
      const source = program.getSourceFile(path);
      const mod = source && checker.getSymbolAtLocation(source);
      const entry =
        mod &&
        checker
          .getExportsOfModule(mod)
          .find(symbol => symbol.name === 'default');
      if (!entry) throw new Error('Missing default export in ' + path);
      const { needs, provides } = inspect(entry);
      if (needs) return true;
      if (provides) return false;
    }
    return false;
  };
}

// Source-read CI inputs include "app/**", "components/**", "lib/**" and "hooks/**".
// Compile the route graph once, then check each page against its ancestor layouts.
const pages = readdirSync('app', { recursive: true, encoding: 'utf8' })
  .filter(file => !file.startsWith('app/') && /(^|\/)page\.tsx?$/.test(file))
  .map(file => join('app', file));
const missingProvider = buildGuard(pages);
it.each(pages)('requires a provider above query hooks in %s', page => {
  expect(missingProvider(page)).toBe(false);
});

it('follows nested components and custom hooks, respecting provider scope', () => {
  const fixtures = {
    'app/sample/Card.tsx': `
      import {useMutation as mutate} from '@tanstack/react-query';
      function useSave() { return mutate({}); }
      export function Card() { useSave(); return null; }
    `,
    'app/sample/page.tsx': `
      import { Card } from './Card';
      import {QueryClientProvider} from '@tanstack/react-query';
      export default function Page() {
        return <><QueryClientProvider><Card /></QueryClientProvider><Card /></>;
      }
    `,
    'app/sample/covered/layout.tsx': `
      import {QueryClientProvider} from '@tanstack/react-query';
      export default function Layout({children}) {
        return <QueryClientProvider>{children}</QueryClientProvider>;
      }
    `,
    'app/sample/covered/page.tsx': "export { Card as default } from '../Card';",
  };
  const routes = ['app/sample/page.tsx', 'app/sample/covered/page.tsx'];
  expect(routes.filter(buildGuard(routes, fixtures))).toEqual([
    'app/sample/page.tsx',
  ]);
});

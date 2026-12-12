import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { TOKEN_MAP } from '../../../scripts/generate-design-tokens-export.mjs';
import {
  importClosure,
  routeEntries,
} from '../../../scripts/lib/component-import-closure.mjs';

const ownershipSchema = z.object({
  families: z.record(
    z.string(),
    z.object({
      owner: z.string(),
      publicImport: z.string(),
      exports: z.array(z.string()),
      ownerFiles: z.array(z.string()).optional(),
    })
  ),
});

const tokenGroupSchema = z.record(z.string(), z.object({ $type: z.string() }));

const tokenGroups = z.object({
  color: tokenGroupSchema,
  space: tokenGroupSchema,
  fontSize: tokenGroupSchema,
  radius: tokenGroupSchema,
});

const variableReferences = (source: string) =>
  Array.from(source.matchAll(/var\(\s*(--[\w-]+)/g), match => match[1]);

function usedTokens(root: string, files: string[], tokens: Buffer) {
  const groups = tokenGroups.parse(JSON.parse(tokens.toString('utf8')));
  const variables = new Set<string>();
  const aliases = new Map<string, Set<string>>();
  const styles = [
    'apps/web/styles/design-system.css',
    'apps/web/styles/generated/design-tokens.css',
    ...files.filter(file => file.endsWith('.css')),
  ];

  for (const file of new Set(styles)) {
    if (!existsSync(join(root, file))) continue;
    const source = readFileSync(join(root, file), 'utf8');
    for (const [, name, value] of source.matchAll(
      /(--[\w-]+)\s*:\s*([^;{}]+)/g
    )) {
      const targets = aliases.get(name) ?? new Set<string>();
      for (const target of variableReferences(value)) targets.add(target);
      aliases.set(name, targets);
    }
  }

  for (const file of files) {
    if (!/\.(?:css|tsx?)$/.test(file) || file.startsWith('apps/web/styles/'))
      continue;
    if (
      !file.startsWith('apps/web/app/') &&
      !file.startsWith('apps/web/components/') &&
      !file.startsWith('packages/ui/')
    )
      continue;
    const source = readFileSync(join(root, file), 'utf8');
    for (const name of variableReferences(source)) variables.add(name);
    for (const [, prefix, name] of source.matchAll(
      /(?<![\w-])(bg|text|border|ring|fill|stroke|rounded|p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?)-([\w-]+)/g
    )) {
      if (prefix === 'rounded') variables.add('--radius-' + name);
      else if (/^[pm]|^gap/.test(prefix)) variables.add('--space-' + name);
      else {
        variables.add('--color-' + name);
        if (prefix === 'text') variables.add('--text-' + name);
      }
    }
  }

  // A utility may consume a semantic alias instead of the exported anchor.
  for (const name of variables) {
    for (const target of aliases.get(name) ?? []) variables.add(target);
  }

  return [
    ...Object.entries(TOKEN_MAP)
      .filter(([name, anchor]) => name in groups.color && variables.has(anchor))
      .map(([name]) => name),
    ...Object.keys(groups.space)
      .filter(name => variables.has('--space-' + name))
      .map(name => 'space.' + name),
    ...Object.keys(groups.fontSize)
      .filter(name => variables.has('--text-' + name))
      .map(name => 'fontSize.' + name),
    ...Object.keys(groups.radius)
      .filter(name => variables.has('--radius-' + name))
      .map(name => 'radius.' + name),
  ].sort();
}

export function bindingPages(root: string, route: string, sources: string[]) {
  // Binding globs can cover a directory with several unrelated pages.
  return sources.flatMap(source =>
    globSync(source.replaceAll('[', '[[]'), { cwd: root }).filter(file => {
      if (!file.startsWith('apps/web/app/') || !file.endsWith('/page.tsx'))
        return false;
      const segments = file
        .slice('apps/web/app/'.length)
        .split('/')
        .slice(0, -1);
      return (
        '/' + segments.filter(segment => !segment.startsWith('(')).join('/') ===
        route
      );
    })
  );
}

export function readSurfaceSources(
  root: string,
  pages: string[],
  tokens: Buffer
) {
  const entries = [
    ...new Set(pages.flatMap(page => routeEntries(root, page))),
  ].sort();
  const { files } = importClosure(root, entries);
  const reachable = new Set(files);
  const ownership = ownershipSchema.parse(
    JSON.parse(
      readFileSync(
        join(root, 'docs/design-system/component-ownership.json'),
        'utf8'
      )
    )
  );
  const components = Object.entries(ownership.families)
    .sort(([left], [right]) => left.localeCompare(right, 'en'))
    .filter(([, { owner, ownerFiles }]) =>
      [owner, ...(ownerFiles ?? [])].some(file => reachable.has(file))
    )
    .map(([id, { owner, publicImport, exports }]) => ({
      id,
      owner,
      publicImport,
      exports,
    }));
  return { components, tokenNames: usedTokens(root, files, tokens) };
}

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  expandedNodeFiles,
  isDirectoryEntry,
  JSDOM_ONLY_REFERENCE,
  sourceLooksHappyDomEligible,
  withoutComments,
} from '../../node-environment-dom-scan';

const testDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(testDir, '..', '..', '..');
const listPath = resolve(webRoot, 'tests/happy-dom-environment-files.json');
const nodeListPath = resolve(webRoot, 'tests/node-environment-files.json');

const listedFiles: unknown = JSON.parse(readFileSync(listPath, 'utf8'));
const nodeEntries: string[] = JSON.parse(readFileSync(nodeListPath, 'utf8'));

function entries(): string[] {
  expect(Array.isArray(listedFiles)).toBe(true);
  return listedFiles as string[];
}

function happyDomFiles(): string[] {
  const nodeSet = new Set(expandedNodeFiles(webRoot, nodeEntries));
  return entries().flatMap(entry => {
    if (!isDirectoryEntry(entry)) return nodeSet.has(entry) ? [] : [entry];
    const dir = resolve(webRoot, entry);
    if (!existsSync(dir)) return [];
    const files: string[] = [];
    const walk = (relDir: string) => {
      for (const dirent of readdirSync(resolve(dir, relDir), {
        withFileTypes: true,
      })) {
        const rel = relDir ? `${relDir}/${dirent.name}` : dirent.name;
        if (dirent.isDirectory()) {
          walk(rel);
          continue;
        }
        if (!dirent.name.endsWith('.test.tsx')) continue;
        const full = `${entry}${rel}`;
        if (!nodeSet.has(full)) files.push(full);
      }
    };
    walk('');
    return files.sort();
  });
}

describe('tests/happy-dom-environment-files.json', () => {
  it('is a sorted duplicate-free list', () => {
    const list = entries();
    for (const entry of list) {
      expect(typeof entry).toBe('string');
      expect(entry).toMatch(/^[^./\\][^\\]*(\.test\.(c|m)?[jt]sx|\/)$/);
    }
    expect(new Set(list).size).toBe(list.length);
    expect(list).toEqual([...list].sort());
  });

  it('lists only existing paths', () => {
    const stale = entries().filter(entry => {
      const target = resolve(webRoot, entry);
      if (!existsSync(target)) return true;
      return isDirectoryEntry(entry) !== statSync(target).isDirectory();
    });
    expect(stale).toEqual([]);
  });

  it('does not overlap the node-environment manifest', () => {
    const nodeSet = new Set(expandedNodeFiles(webRoot, nodeEntries));
    const overlap = entries().filter(
      entry => !isDirectoryEntry(entry) && nodeSet.has(entry)
    );
    expect(overlap).toEqual([]);
  });

  it.each(happyDomFiles())('%s needs DOM but not jsdom-only APIs', entry => {
    const path = resolve(webRoot, entry);
    if (!existsSync(path)) return;
    const source = withoutComments(readFileSync(path, 'utf8'));
    expect(sourceLooksHappyDomEligible(source)).toBe(true);
    expect(JSDOM_ONLY_REFERENCE.test(source)).toBe(false);
  });

  it('is wired into the unit config as a happy-dom project', () => {
    const config = readFileSync(
      resolve(webRoot, 'vitest.config.fast.mts'),
      'utf8'
    );
    expect(config).toContain("'tests/happy-dom-environment-files.json'");
    expect(config).toMatch(
      /name: 'happy-dom',\s*environment: 'happy-dom',\s*include: happyDomEnvironmentGlobs/
    );
  });
});

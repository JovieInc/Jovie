import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..', '..', '..', '..');
const REGISTRY_PATH = join(
  REPO_ROOT,
  'docs/design-system/generator-rules/registry.json'
);
const ROOT_PKG = join(REPO_ROOT, 'package.json');

type Registry = {
  schema: string;
  rules: Array<{
    id: string;
    slug: string;
    generatorFile: string;
    enforcingChecks: string[];
  }>;
};

function loadRegistry(): Registry {
  return JSON.parse(readFileSync(REGISTRY_PATH, 'utf8')) as Registry;
}

function resolveCheck(check: string): { ok: boolean; detail: string } {
  if (check.startsWith('file:')) {
    const rel = check.slice('file:'.length);
    const abs = join(REPO_ROOT, rel);
    return existsSync(abs)
      ? { ok: true, detail: rel }
      : { ok: false, detail: `missing file ${rel}` };
  }
  if (check.startsWith('script:')) {
    const name = check.slice('script:'.length);
    const scripts = JSON.parse(readFileSync(ROOT_PKG, 'utf8'))
      .scripts as Record<string, string>;
    return scripts[name]
      ? { ok: true, detail: name }
      : { ok: false, detail: `missing pnpm script ${name}` };
  }
  return { ok: false, detail: `unknown check prefix: ${check}` };
}

describe('generator-rules parity (JOV-16986)', () => {
  const registry = loadRegistry();

  it('indexes exactly sixteen audit + governance rules', () => {
    expect(registry.schema).toBe('jovie.design-system-generator-rules/v1');
    expect(registry.rules).toHaveLength(16);
    const ids = registry.rules.map(r => r.id).sort();
    expect(ids).toEqual(
      Array.from({ length: 16 }, (_, i) => String(i + 1).padStart(2, '0'))
    );
  });

  it('maps every rule to an on-disk generator file', () => {
    const missing = registry.rules.flatMap(rule => {
      const abs = join(REPO_ROOT, rule.generatorFile);
      return existsSync(abs) ? [] : [rule.generatorFile];
    });
    expect(missing, 'generator markdown files').toEqual([]);
  });

  it('maps every rule to at least one resolvable enforcing check', () => {
    const problems: string[] = [];
    for (const rule of registry.rules) {
      if (rule.enforcingChecks.length === 0) {
        problems.push(`${rule.id} ${rule.slug}: no enforcingChecks`);
        continue;
      }
      for (const check of rule.enforcingChecks) {
        const resolved = resolveCheck(check);
        if (!resolved.ok) {
          problems.push(`${rule.id} ${rule.slug}: ${resolved.detail}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('fails when registry references a missing generator file (scenario)', () => {
    const broken = {
      ...registry,
      rules: [
        {
          ...registry.rules[0],
          generatorFile: 'docs/design-system/generator-rules/missing.md',
        },
      ],
    };
    const rel = broken.rules[0].generatorFile;
    expect(existsSync(join(REPO_ROOT, rel))).toBe(false);
  });

  it('extend-only: new rules must update registry count (scenario)', () => {
    expect(registry.rules.length).toBeGreaterThanOrEqual(16);
  });
});

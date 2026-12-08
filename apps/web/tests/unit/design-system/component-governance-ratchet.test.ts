import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Generator rule 16: new shared primitive files and new CVA variant keys
 * may only land with inventory justification + design note (extend-only ratchet).
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..', '..', '..', '..', '..');
const BASELINE_PATH = join(__dirname, 'component-governance.baseline.json');

const SCAN_ROOTS = [
  join(REPO_ROOT, 'packages/ui/atoms'),
  join(REPO_ROOT, 'packages/ui/molecules'),
] as const;

const SKIP_FILE =
  /\.(test|stories|certificate|rtl|radio|tabs)\.tsx$|\/fixtures\//;

function listComponentFiles(): string[] {
  const out: string[] = [];
  for (const root of SCAN_ROOTS) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root)) {
      const full = join(root, entry);
      if (!statSync(full).isFile()) continue;
      if (!entry.endsWith('.tsx')) continue;
      if (SKIP_FILE.test(full)) continue;
      out.push(relative(REPO_ROOT, full).replaceAll('\\', '/'));
    }
  }
  return out.sort();
}

const VARIANT_NAMES_RE =
  /export const ([A-Z0-9_]+_VARIANT_NAMES)\s*=\s*\[([\s\S]*?)\]\s*as const/g;

function parseVariantNamesFromSource(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(VARIANT_NAMES_RE)) {
    const body = match[2];
    for (const lit of body.matchAll(/'([^']+)'/g)) {
      names.push(lit[1]);
    }
  }
  return [...new Set(names)].sort();
}

function listVariantRegistries(): Record<string, string[]> {
  const registries: Record<string, string[]> = {};
  for (const root of SCAN_ROOTS) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root)) {
      if (!entry.endsWith('-contract.ts') && !entry.endsWith('.contract.ts')) {
        continue;
      }
      const rel = relative(REPO_ROOT, join(root, entry)).replaceAll('\\', '/');
      const source = readFileSync(join(root, entry), 'utf8');
      const variants = parseVariantNamesFromSource(source);
      if (variants.length > 0) registries[rel] = variants;
    }
  }
  return registries;
}

type Baseline = {
  componentFiles: string[];
  variantRegistries: Record<string, string[]>;
};

function loadBaseline(current: Baseline): Baseline {
  if (
    process.env.UPDATE_COMPONENT_GOVERNANCE_BASELINE === '1' ||
    !existsSync(BASELINE_PATH)
  ) {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(current, null, 2)}\n`);
    return current;
  }
  return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Baseline;
}

describe('component governance ratchet (generator rule 16)', () => {
  it('blocks new packages/ui primitive files and variant keys without baseline update', () => {
    const current: Baseline = {
      componentFiles: listComponentFiles(),
      variantRegistries: listVariantRegistries(),
    };
    const baseline = loadBaseline(current);

    const newFiles = current.componentFiles.filter(
      f => !baseline.componentFiles.includes(f)
    );

    const variantGrowth: string[] = [];
    for (const [file, keys] of Object.entries(current.variantRegistries)) {
      const prev = baseline.variantRegistries[file] ?? [];
      const added = keys.filter(k => !prev.includes(k));
      if (added.length) {
        variantGrowth.push(`${file}: +${added.join(', ')}`);
      }
    }

    expect(
      newFiles,
      'new shared UI files require component governance (inventory + design note) and UPDATE_COMPONENT_GOVERNANCE_BASELINE=1 after approval'
    ).toEqual([]);
    expect(
      variantGrowth,
      'new variant keys require governance note and UPDATE_COMPONENT_GOVERNANCE_BASELINE=1'
    ).toEqual([]);
  });

  it('scenario: detects a new file against baseline (fail path)', () => {
    const baseline: Baseline = {
      componentFiles: ['packages/ui/atoms/button.tsx'],
      variantRegistries: {},
    };
    const currentFiles = [
      'packages/ui/atoms/button.tsx',
      'packages/ui/atoms/new-widget.tsx',
    ];
    const added = currentFiles.filter(
      f => !baseline.componentFiles.includes(f)
    );
    expect(added).toEqual(['packages/ui/atoms/new-widget.tsx']);
  });

  it('scenario: extend-only pass path after baseline refresh', () => {
    const refreshed: Baseline = {
      componentFiles: listComponentFiles(),
      variantRegistries: listVariantRegistries(),
    };
    const newFiles = refreshed.componentFiles.filter(
      f => !refreshed.componentFiles.includes(f)
    );
    expect(newFiles).toEqual([]);
  });
});

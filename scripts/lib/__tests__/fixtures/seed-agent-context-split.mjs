import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

/** Minimal tree so `evaluate()` and `proveAgentsSplit()` pass in temp repos. */
export function seedAgentContextSplit(dir) {
  for (const rel of [
    'canon/OPERATING_SYSTEM.md',
    'canon/FLEET.md',
    'canon/ENGINEERING.md',
    '.claude/rules/engineering-standard.md',
    '.claude/skills/vercel-ecosystem/SKILL.md',
  ]) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    if (rel.endsWith('engineering-standard.md')) {
      cpSync(join(REPO_ROOT, rel), join(dir, rel));
    } else {
      writeFileSync(join(dir, rel), '# Valid\n');
    }
  }
  for (const rel of [
    'scripts/agent-context/agents-split-manifest.json',
    'scripts/agent-context/agents-sections.json',
  ]) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    cpSync(join(REPO_ROOT, rel), join(dir, rel));
  }
  const manifest = JSON.parse(
    readFileSync(
      join(dir, 'scripts/agent-context/agents-split-manifest.json'),
      'utf8'
    )
  );
  for (const shard of Object.keys(manifest)) {
    if (shard === 'AGENTS.md') continue;
    mkdirSync(dirname(join(dir, shard)), { recursive: true });
    cpSync(join(REPO_ROOT, shard), join(dir, shard));
  }
}

export function paddedAgentsOverBudget() {
  const base = readFileSync(join(REPO_ROOT, 'AGENTS.md'), 'utf8');
  return base + ' '.repeat(6081 - Buffer.byteLength(base, 'utf8'));
}

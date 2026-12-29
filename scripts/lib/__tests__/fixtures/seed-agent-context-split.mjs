import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

/** Minimal tree so `evaluate()` and `proveAgentsSplit()` pass in temp repos. */
export function seedAgentContextSplit(dir) {
  for (const rel of [
    'canon/OPERATING_SYSTEM.md',
    'canon/FLEET.md',
    '.claude/rules/pr-stacking.md',
    '.claude/skills/vercel-ecosystem/SKILL.md',
    'docs/agents/merge-queue-intake.md',
    '.claude/skills/design-principles/SKILL.md',
    '.claude/skills/project-goals/SKILL.md',
    '.claude/skills/empirical-research/SKILL.md',
  ]) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), '# Valid\n');
  }
  mkdirSync(join(dir, 'scripts/anti-slop/prose-ratchet'), { recursive: true });
  writeFileSync(
    join(dir, 'scripts/anti-slop/prose-ratchet/conversion-queue.json'),
    '{}\n'
  );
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
  const target = Math.max(6081, Buffer.byteLength(base, 'utf8') + 1);
  const pad = target - Buffer.byteLength(base, 'utf8');
  return base + ' '.repeat(Math.max(0, pad));
}
